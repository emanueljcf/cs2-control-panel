let dashboardInitialized = false;
let convarsCache = null;
let presetsCache = [];

async function initDashboard() {
  if (dashboardInitialized) {
    refreshStatus();
    return;
  }
  dashboardInitialized = true;

  convarsCache = await api.getConvars();

  await refreshStatus();
  await loadMaps();
  await loadModes();
  await loadServerSettings();
  await loadModeSettings(document.getElementById('settings-mode-select').value);
  await loadPresets();

  document.getElementById('btn-start').addEventListener('click', async () => {
    await api.serverStart();
    refreshStatus();
  });
  document.getElementById('btn-stop').addEventListener('click', async () => {
    if (!confirm('Isto desliga TODOS os jogadores. Continuar?')) return;
    await api.serverStop();
    refreshStatus();
  });
  document.getElementById('btn-restart').addEventListener('click', async () => {
    if (!confirm('Isto desliga TODOS os jogadores e reinicia o processo. Continuar?')) return;
    await api.serverRestart();
    refreshStatus();
  });
  document.getElementById('btn-adopt').addEventListener('click', async () => {
    await api.adopt();
    refreshStatus();
  });

  document.getElementById('btn-check-update').addEventListener('click', checkForGameUpdate);
  document.getElementById('btn-run-update').addEventListener('click', async () => {
    if (!confirm('Isto para o servidor, atualiza o jogo e arranca outra vez. Desliga TODOS os jogadores durante uns minutos. Continuar?')) return;
    await api.runUpdate();
    pollUpdateProgress();
  });
  // Se uma atualização já estava em curso (ex. painel reiniciado a meio), retoma o acompanhamento.
  api.getUpdateStatus().then((s) => { if (s.running) pollUpdateProgress(); });

  document.getElementById('btn-change-map').addEventListener('click', async () => {
    const map = document.getElementById('live-map-select').value;
    const result = await api.changeMap(map);
    showLiveFeedback(result);
    refreshStatus();
  });
  document.getElementById('btn-restart-match').addEventListener('click', async () => {
    const result = await api.restartMatch();
    showLiveFeedback(result);
  });
  document.getElementById('btn-knife-round').addEventListener('click', async () => {
    if (!confirm('Zera o placar já e avisa no chat que é a ronda de faca. Continuar?')) return;
    const result = await api.startKnifeRound();
    showLiveFeedback(result);
  });
  document.getElementById('btn-restart-round').addEventListener('click', async () => {
    const result = await api.restartRound();
    showLiveFeedback(result);
  });
  document.getElementById('btn-restart-overtime').addEventListener('click', async () => {
    if (!confirm('Repõe o placar tal como estava mesmo antes do prolongamento começar, descartando as rondas de prolongamento já jogadas. Continuar?')) return;
    try {
      const result = await api.restartFromOvertime();
      showLiveFeedback(result);
    } catch (err) {
      showLiveFeedback({ applied: false, warning: err.message });
    } finally {
      refreshRoundBackupsStatus();
    }
  });
  document.getElementById('btn-revert-rounds').addEventListener('click', () => {
    const rounds = Number(document.getElementById('revert-rounds-input').value);
    if (!Number.isInteger(rounds) || rounds < 1) return;
    performRevertRounds(rounds);
  });
  document.getElementById('round-backups-list').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-revert-rounds]');
    if (!btn) return;
    performRevertRounds(Number(btn.dataset.revertRounds));
  });
  refreshRoundBackupsStatus();

  document.querySelectorAll('.subtab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.subtab-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      document.querySelectorAll('.subtab-content').forEach((c) => c.classList.add('hidden'));
      document.getElementById(`subtab-${btn.dataset.subtab}`).classList.remove('hidden');
      if (btn.dataset.subtab === 'partidas-anteriores') refreshRoundArchives();
    });
  });
  document.getElementById('round-archives-list').addEventListener('click', async (e) => {
    const expandBtn = e.target.closest('button[data-expand-archive]');
    if (expandBtn) {
      toggleArchiveDetail(expandBtn.dataset.expandArchive);
      return;
    }
    const deleteBtn = e.target.closest('button[data-delete-archive]');
    if (deleteBtn) {
      if (!confirm('Apaga esta partida arquivada de vez (não dá para desfazer). Continuar?')) return;
      let keepDemo = false;
      if (deleteBtn.dataset.hasDemo) {
        keepDemo = !confirm('Esta partida tem uma demo gravada. Apagar a demo também?\n\nOK = apagar tudo. Cancelar = apagar a partida mas guardar a demo.');
      }
      const id = deleteBtn.dataset.deleteArchive;
      const result = await api.deleteRoundArchive(id, keepDemo);
      if (result.demoKept) alert(`Partida apagada, demo guardada em backups/round-history-archive/.../${id}/`);
      refreshRoundArchives();
      return;
    }
    const restoreBtn = e.target.closest('button[data-restore-archive-id]');
    if (restoreBtn) {
      const { restoreArchiveId: id, restoreArchiveFile: file } = restoreBtn.dataset;
      if (!confirm('Isto repõe o placar/dinheiro/equipamento desta ronda arquivada e o jogo continua a partir daqui, pondo de lado o que a partida atual tinha progredido. O servidor tem de estar já no mesmo mapa desta ronda. Continuar?')) return;
      try {
        const result = await api.restoreArchivedRound(id, file);
        showLiveFeedback(result);
      } catch (err) {
        showLiveFeedback({ applied: false, warning: err.message });
      } finally {
        refreshRoundBackupsStatus();
      }
    }
  });
  document.getElementById('btn-reset-warmup').addEventListener('click', async () => {
    if (!confirm('Isto zera o placar e devolve o jogo ao aquecimento (ninguém é desconectado). Continuar?')) return;
    const result = await api.resetToWarmup();
    showLiveFeedback(result);
  });
  document.getElementById('btn-change-mode').addEventListener('click', async () => {
    const value = document.getElementById('mode-select').value;
    let result;
    if (value.startsWith('preset:')) {
      result = await api.applyPreset(value.slice('preset:'.length));
    } else {
      result = await api.changeMode(value);
    }
    showLiveFeedback(result);
    refreshStatus();
    document.getElementById('settings-mode-select').value = value;
    loadModeSettings(value);
  });

  document.getElementById('btn-pause').addEventListener('click', async () => {
    const isFixed = document.getElementById('pause-type-select').value === 'fixed';
    const duration = isFixed ? Number(document.getElementById('pause-duration-input').value) : null;
    const result = await api.pauseMatch(duration);
    showLiveFeedback(result);
    refreshPauseState();
  });
  document.getElementById('btn-unpause').addEventListener('click', async () => {
    const result = await api.unpauseMatch();
    showLiveFeedback(result);
    refreshPauseState();
  });
  document.getElementById('pause-type-select').addEventListener('change', (e) => {
    document.getElementById('pause-duration-input').disabled = e.target.value === 'indefinite';
  });
  refreshPauseState();
  setInterval(refreshPauseState, 5000);
  setInterval(refreshRoundBackupsStatus, 10000);

  document.querySelectorAll('.tab-btn').forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));
  setInterval(() => {
    if (document.getElementById('tab-jogadores').classList.contains('hidden')) return;
    loadPlayers();
  }, 5000);
  setupModsTab();

  document.getElementById('btn-change-password').addEventListener('click', async () => {
    const current = document.getElementById('change-pw-current').value;
    const next = document.getElementById('change-pw-new').value;
    const confirm = document.getElementById('change-pw-confirm').value;
    const feedback = document.getElementById('change-password-feedback');
    if (next.length < 8) {
      feedback.textContent = 'A nova password tem de ter pelo menos 8 caracteres.';
      feedback.className = 'warning';
      return;
    }
    if (next !== confirm) {
      feedback.textContent = 'A confirmação não corresponde à nova password.';
      feedback.className = 'warning';
      return;
    }
    try {
      await api.changePassword(current, next);
      feedback.textContent = 'Password alterada com sucesso.';
      feedback.className = 'hint';
      document.getElementById('change-pw-current').value = '';
      document.getElementById('change-pw-new').value = '';
      document.getElementById('change-pw-confirm').value = '';
    } catch (err) {
      feedback.textContent = err.message || 'Não foi possível mudar a password.';
      feedback.className = 'warning';
    }
  });

  document.getElementById('btn-save-mapcycle').addEventListener('click', saveMapcycle);
  document.getElementById('btn-save-server-settings').addEventListener('click', saveServerSettings);
  document.getElementById('settings-mode-select').addEventListener('change', (e) => loadModeSettings(e.target.value));
  document.getElementById('btn-apply-mode-settings').addEventListener('click', applyModeSettingsLive);
  document.getElementById('btn-update-preset').addEventListener('click', updateExistingPreset);
  document.getElementById('btn-save-as-preset').addEventListener('click', saveAsPreset);
  document.getElementById('raw-overrides').addEventListener('input', () => markModeDirty());
  document.getElementById('btn-apply-all').addEventListener('click', async () => {
    await api.applyAll(false);
    alert('Ficheiros .cfg reconstruídos a partir das definições guardadas.');
  });

  setInterval(refreshStatus, 10000);
}

function showLiveFeedback(result) {
  const el = document.getElementById('live-feedback');
  if (result.applied) {
    el.textContent = 'Aplicado ao vivo com sucesso.';
    el.className = 'hint';
  } else {
    el.textContent = result.warning || 'Não foi possível aplicar ao vivo — fica pendente.';
    el.className = 'warning';
  }
}

const UPDATE_PHASE_LABEL = {
  stopping: 'A parar o servidor...',
  downloading: 'A descarregar a atualização (pode demorar alguns minutos)...',
  'reapplying-configs': 'A reaplicar as configurações...',
  starting: 'A arrancar o servidor...',
  done: 'Atualizado e a correr novamente.',
  error: 'Falhou.',
};

async function checkForGameUpdate() {
  const resultEl = document.getElementById('update-check-result');
  const runBtn = document.getElementById('btn-run-update');
  resultEl.textContent = 'A verificar...';
  resultEl.className = 'hint';
  try {
    const { upToDate, localBuildId, remoteBuildId } = await api.checkUpdate();
    if (upToDate) {
      resultEl.textContent = `Servidor atualizado (build ${localBuildId}).`;
      resultEl.className = 'hint';
      runBtn.classList.add('hidden');
    } else {
      resultEl.textContent = `Atualização disponível: local ${localBuildId ?? '?'} → Steam ${remoteBuildId}.`;
      resultEl.className = 'warning';
      runBtn.classList.remove('hidden');
    }
  } catch (err) {
    resultEl.textContent = `Não foi possível verificar: ${err.message}`;
    resultEl.className = 'warning';
  }
}

async function pollUpdateProgress() {
  const progressEl = document.getElementById('update-progress');
  const poll = async () => {
    const state = await api.getUpdateStatus();
    progressEl.textContent = UPDATE_PHASE_LABEL[state.phase] || state.phase || '';
    progressEl.className = state.phase === 'error' ? 'warning' : 'hint';
    if (state.running) {
      setTimeout(poll, 3000);
    } else if (state.phase === 'done') {
      refreshStatus();
      checkForGameUpdate();
    } else if (state.error) {
      progressEl.textContent = `Falhou: ${state.error}`;
      progressEl.className = 'warning';
    }
  };
  poll();
}

async function refreshStatus() {
  const status = await api.status();
  const body = document.getElementById('status-body');
  const badge = status.running
    ? (status.managed ? '<span class="badge running">a correr</span>' : '<span class="badge unmanaged">a correr (fora do painel)</span>')
    : '<span class="badge stopped">parado</span>';

  const rconDot = status.rconAvailable
    ? '<span class="badge running">disponível</span>'
    : '<span class="badge stopped">não configurado</span>';

  body.innerHTML = `
    <div class="stat-tile">
      <div class="stat-label">Estado</div>
      <div class="stat-value">${badge}</div>
    </div>
    <div class="stat-tile">
      <div class="stat-label">IP do servidor</div>
      <div class="stat-value mono">${status.ip}:${status.port}
        <button type="button" class="secondary copy-btn" id="btn-copy-ip">Copiar</button>
      </div>
    </div>
    <div class="stat-tile">
      <div class="stat-label">Modo ativo</div>
      <div class="stat-value">${activeModeLabel(status.activeMode, status.activePresetId)}</div>
    </div>
    <div class="stat-tile">
      <div class="stat-label">Mapa ativo</div>
      <div class="stat-value">${status.activeMap || '-'}</div>
    </div>
    <div class="stat-tile">
      <div class="stat-label">RCON</div>
      <div class="stat-value">${rconDot}</div>
    </div>
    ${status.pid ? `
    <div class="stat-tile">
      <div class="stat-label">PID</div>
      <div class="stat-value mono">${status.pid}</div>
    </div>` : ''}
  `;
  const copyBtn = document.getElementById('btn-copy-ip');
  if (copyBtn) {
    copyBtn.addEventListener('click', () => {
      navigator.clipboard?.writeText(`${status.ip}:${status.port}`).catch(() => {});
    });
  }

  document.getElementById('btn-adopt').classList.toggle('hidden', !(status.running && !status.managed));

  const rconWarning = document.getElementById('rcon-warning');
  if (!status.rconAvailable) {
    rconWarning.textContent = 'Ativa o RCON e reinicia uma vez (em "Definições do servidor") para desbloquear aplicação imediata de mapa, modo, placar e definições sem desligar ninguém.';
    rconWarning.classList.remove('hidden');
  } else {
    rconWarning.classList.add('hidden');
  }
}

function switchTab(tab) {
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  document.getElementById('tab-painel').classList.toggle('hidden', tab !== 'painel');
  document.getElementById('tab-jogadores').classList.toggle('hidden', tab !== 'jogadores');
  document.getElementById('tab-mods').classList.toggle('hidden', tab !== 'mods');
  if (tab === 'jogadores') {
    loadPlayers();
    loadBans();
  }
  if (tab === 'mods') {
    refreshModsStatus();
    loadMatchzySettings();
    refreshMatchzyMatchReport();
  }
}

function simNao(value) {
  return value ? 'Sim' : 'Não';
}

async function refreshModsStatus() {
  const feedback = document.getElementById('mods-feedback');
  try {
    const status = await api.getModsStatus();
    document.getElementById('mods-stat-files').textContent = simNao(status.filesInstalled);
    document.getElementById('mods-stat-active').textContent = simNao(status.metaActive);
    document.getElementById('mods-stat-matchzy').textContent = simNao(status.matchzyLoaded);
    document.getElementById('mods-restart-warning').classList.toggle('hidden', !status.needsRestartToActivate);
    document.getElementById('btn-mods-enable').disabled = !status.metaActive || status.matchzyLoaded;
    document.getElementById('btn-mods-disable').disabled = !status.metaActive || !status.matchzyLoaded;
    document.getElementById('btn-mods-restart').disabled = !status.needsRestartToActivate;
    return status;
  } catch (err) {
    feedback.textContent = err.message || 'Não foi possível obter o estado dos mods.';
    feedback.className = 'warning';
    return null;
  }
}

function formatBytes(bytes) {
  if (!bytes) return '0 MB';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

// Só leitura - nada aqui tem botão de reverter/recuperar, ver hint fixo no
// HTML para o porquê. Aparece só quando houver mesmo rondas/demos do
// MatchZy por ver (passado ou presente - mesmo já "Adormecido" de novo,
// fica visível o que ficou gravado enquanto esteve em Modo de partida).
async function refreshMatchzyMatchReport() {
  const card = document.getElementById('matchzy-match-card');
  try {
    const report = await api.getMatchzyCurrentMatch();
    const hasData = report.rounds.length > 0 || report.demos.length > 0;
    card.classList.toggle('hidden', !hasData);
    if (!hasData) return;

    document.getElementById('matchzy-match-demos').innerHTML = report.demos.map((d) => {
      const when = formatClockTime(d.mtimeMs);
      return `<p class="hint">🎥 ${escapeHtml(d.file)} — ${when} — ${formatBytes(d.sizeBytes)} — `
        + `<a href="/api/mods/matchzy/demo/${encodeURIComponent(d.file)}">Descarregar</a></p>`;
    }).join('');

    document.getElementById('matchzy-match-rounds').innerHTML = report.rounds.map((r) => {
      const when = r.info?.timestampMs ? formatClockTime(r.info.timestampMs) : formatRelativeTime(r.mtimeMs);
      let detail = '';
      if (r.info) {
        const parts = [];
        if (r.info.score) parts.push(`Placar ${r.info.score.team1}-${r.info.score.team2}`);
        if (r.info.map) parts.push(escapeHtml(r.info.map));
        if (r.info.players?.length) {
          parts.push(r.info.players.map((p) => `${escapeHtml(p.name)} ${p.kills}K/${p.deaths}D/${p.assists}A`).join(' · '));
        }
        if (parts.length) detail = `<div class="round-backup-detail">${parts.join(' · ')}</div>`;
      }
      return `<div class="round-backup-row">
        <div class="round-backup-row-header">
          <span class="round-backup-label">Ronda <strong>${r.round}</strong> — ${when}</span>
        </div>${detail}</div>`;
    }).join('');
  } catch (_) {
    card.classList.add('hidden');
  }
}

function modsFeedback(result, fallbackOk) {
  const feedback = document.getElementById('mods-feedback');
  if (result.applied) {
    feedback.textContent = fallbackOk;
    feedback.className = 'hint';
  } else {
    feedback.textContent = result.error || result.warning || 'Não foi possível aplicar.';
    feedback.className = 'warning';
  }
}

function setupModsTab() {
  document.getElementById('btn-mods-install').addEventListener('click', async () => {
    try {
      const result = await api.installMods();
      modsFeedback({ applied: true }, result.hookPendingRestart
        ? 'Ficheiros instalados/atualizados. A linha do gameinfo.gi ainda não pôde ser escrita (servidor a correr) — fica garantida no próximo "Reiniciar servidor para ativar".'
        : 'Ficheiros instalados/atualizados.');
    } catch (err) {
      modsFeedback({ applied: false, error: err.message });
    }
    refreshModsStatus();
  });

  document.getElementById('btn-mods-enable').addEventListener('click', async () => {
    try {
      const result = await api.enableMatchzy();
      modsFeedback(result, 'MatchZy ligado.');
    } catch (err) {
      modsFeedback({ applied: false, error: err.message });
    }
    refreshModsStatus();
  });

  document.getElementById('btn-mods-disable').addEventListener('click', async () => {
    if (!confirm('Desliga o MatchZy agora mesmo (sem reiniciar nada) — o servidor continua a correr exatamente como antes de instalar isto. Continuar?')) return;
    try {
      const result = await api.disableMatchzy();
      modsFeedback(result, 'MatchZy desligado.');
    } catch (err) {
      modsFeedback({ applied: false, error: err.message });
    }
    refreshModsStatus();
  });

  document.getElementById('btn-mods-restart').addEventListener('click', async () => {
    if (!confirm('ATENÇÃO: isto reinicia o servidor CS2 agora mesmo - se houver jogadores ligados, todos são desconectados por uns segundos. Continuar?')) return;
    try {
      const result = await api.restartToActivateMods();
      const disconnected = result.disconnectedHumans ? ` (${result.disconnectedHumans} jogador(es) desconectado(s))` : '';
      modsFeedback(result, `Servidor reiniciado${disconnected} — MetaMod/CounterStrikeSharp/MatchZy já devem estar ativos.`);
    } catch (err) {
      modsFeedback({ applied: false, error: err.message });
    }
    refreshModsStatus();
    refreshStatus();
  });

  document.getElementById('btn-mods-check-update').addEventListener('click', checkModsUpdate);
  document.getElementById('btn-mods-run-update').addEventListener('click', async () => {
    if (!confirm('Descarrega e instala a última versão de cada mod (só ficheiros - não reinicia o servidor). Continuar?')) return;
    try {
      await api.runModsUpdate();
      pollModsUpdateProgress();
    } catch (err) {
      document.getElementById('mods-update-progress').textContent = err.message;
      document.getElementById('mods-update-progress').className = 'warning';
    }
  });
  api.getModsUpdateStatus().then((s) => { if (s.running) pollModsUpdateProgress(); });

  document.getElementById('btn-save-matchzy-settings').addEventListener('click', saveMatchzySettings);
}

const MODS_UPDATE_PHASE_LABEL = {
  downloading: 'A descarregar as últimas versões do GitHub...',
  installing: 'A instalar os ficheiros...',
  done: 'Atualizado.',
  error: 'Falhou.',
};

async function checkModsUpdate() {
  const listEl = document.getElementById('mods-update-list');
  const runBtn = document.getElementById('btn-mods-run-update');
  listEl.textContent = 'A verificar...';
  try {
    const results = await api.checkModsUpdate();
    listEl.innerHTML = Object.values(results).map((r) => {
      if (r.error) return `${r.label}: não foi possível verificar (${r.error})`;
      return `${r.label}: instalado ${r.installedVersion || '?'} — último ${r.latestVersion} ${r.upToDate ? '(atualizado)' : '(ATUALIZAÇÃO DISPONÍVEL)'}`;
    }).join('<br>');
    const anyOutdated = Object.values(results).some((r) => !r.upToDate && !r.error);
    runBtn.classList.toggle('hidden', !anyOutdated);
  } catch (err) {
    listEl.textContent = `Não foi possível verificar: ${err.message}`;
  }
}

async function pollModsUpdateProgress() {
  const progressEl = document.getElementById('mods-update-progress');
  const poll = async () => {
    const state = await api.getModsUpdateStatus();
    progressEl.textContent = MODS_UPDATE_PHASE_LABEL[state.phase] || state.phase || '';
    progressEl.className = state.phase === 'error' ? 'warning' : 'hint';
    if (state.running) {
      setTimeout(poll, 3000);
      return;
    }
    if (state.phase === 'done') {
      if (state.skippedFiles?.length) {
        progressEl.textContent += ` Alguns ficheiros estavam em uso e ficaram pendentes para o próximo "Reiniciar servidor para ativar" (${state.skippedFiles.length}).`;
      }
      checkModsUpdate();
      refreshModsStatus();
    } else if (state.phase === 'error') {
      progressEl.textContent = `Falhou: ${state.error}`;
      progressEl.className = 'warning';
    }
  };
  poll();
}

let matchzyFieldsCache = null;

async function loadMatchzySettings() {
  const { fields, values } = await api.getMatchzySettings();
  matchzyFieldsCache = fields;
  const form = document.getElementById('matchzy-settings-form');
  form.innerHTML = renderFieldsGrouped(fields, (f) => values[f.key]);
}

async function saveMatchzySettings() {
  const form = document.getElementById('matchzy-settings-form');
  const changes = {};
  (matchzyFieldsCache || []).forEach((entry) => {
    const el = form.querySelector(`[data-key="${entry.key}"]`);
    if (el) changes[entry.key] = readFieldValue(entry, el);
  });
  const feedback = document.getElementById('matchzy-settings-feedback');
  try {
    const result = await api.saveMatchzySettings(changes);
    feedback.textContent = result.warnings?.length ? result.warnings.join(' ') : 'Guardado.';
    feedback.className = result.warnings?.length ? 'warning' : 'hint';
  } catch (err) {
    feedback.textContent = err.message;
    feedback.className = 'warning';
  }
}

async function loadBans() {
  const { bans } = await api.getBans();
  const tbody = document.getElementById('bans-tbody');
  if (!bans.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="hint">Sem histórico ainda.</td></tr>';
    return;
  }
  tbody.innerHTML = bans.map((b) => `
    <tr data-id="${b.id}">
      <td>${new Date(b.bannedAt).toLocaleString('pt-PT')}</td>
      <td>${b.name || '-'}</td>
      <td>${b.address || '-'}</td>
      <td>${b.minutes === 0 ? 'Permanente' : `${b.minutes} min`}</td>
      <td>${b.reason || '-'}</td>
      <td>${b.liftedAt ? 'Levantado' : 'Ativo'}</td>
      <td>${b.liftedAt ? '-' : '<button type="button" class="secondary btn-unban">Desbanir</button>'}</td>
    </tr>
  `).join('');
  tbody.querySelectorAll('.btn-unban').forEach((btn) => btn.addEventListener('click', async (e) => {
    const id = e.target.closest('tr').dataset.id;
    const result = await api.unbanEntry(id);
    document.getElementById('bans-feedback').textContent = result.warning || 'Tentativa de desbanir feita.';
    loadBans();
  }));
}

document.getElementById('btn-clear-all-bans')?.addEventListener('click', async () => {
  if (!confirm('Isto apaga TODOS os banimentos guardados pelo motor (ficheiro). Continuar?')) return;
  const result = await api.clearAllBans();
  document.getElementById('bans-feedback').textContent = result.warning;
  loadBans();
});

async function loadPlayers() {
  const warning = document.getElementById('players-warning');
  const tbody = document.getElementById('players-tbody');
  try {
    const { players } = await api.getPlayers();
    warning.classList.add('hidden');
    if (!players.length) {
      tbody.innerHTML = '<tr><td colspan="7" class="hint">Ninguém ligado.</td></tr>';
      return;
    }
    tbody.innerHTML = players.map((p) => `
      <tr data-userid="${p.userid}">
        <td>${p.userid}</td>
        <td>${p.name}${p.isBot ? ' <span class="hint">(bot)</span>' : ''}</td>
        <td>${p.time ?? '-'}</td>
        <td>${p.ping}</td>
        <td>${p.loss}</td>
        <td>${p.address ?? '-'}</td>
        <td>
          <button type="button" class="secondary btn-kick">Kick</button>
          <button type="button" class="danger btn-ban">Banir</button>
          ${p.isBot ? `
            <button type="button" class="live btn-bot-move" data-team="t">Mover p/ T</button>
            <button type="button" class="live btn-bot-move" data-team="ct">Mover p/ CT</button>
          ` : ''}
        </td>
      </tr>
    `).join('');
    tbody.querySelectorAll('.btn-kick').forEach((btn) => btn.addEventListener('click', async (e) => {
      const userid = e.target.closest('tr').dataset.userid;
      if (!confirm(`Kickar o jogador #${userid}?`)) return;
      await api.kickPlayer(userid, 'Removido pelo administrador');
      loadPlayers();
    }));
    tbody.querySelectorAll('.btn-ban').forEach((btn) => btn.addEventListener('click', async (e) => {
      const row = e.target.closest('tr');
      const userid = row.dataset.userid;
      const player = players.find((p) => p.userid === userid);
      const minutesStr = prompt('Duração do banimento em minutos (0 = permanente):', '60');
      if (minutesStr === null) return;
      await api.banPlayer(userid, Number(minutesStr) || 0, 'Banido pelo administrador', player?.name, player?.address);
      loadPlayers();
      loadBans();
    }));
    tbody.querySelectorAll('.btn-bot-move').forEach((btn) => btn.addEventListener('click', async (e) => {
      const row = e.target.closest('tr');
      const userid = row.dataset.userid;
      const player = players.find((p) => p.userid === userid);
      const team = e.target.dataset.team;
      await api.moveBotToTeam(player.name, team);
      loadPlayers();
    }));
  } catch (err) {
    warning.textContent = err.message || 'RCON indisponível — ativa-o e reinicia uma vez para ver os jogadores ligados.';
    warning.classList.remove('hidden');
    tbody.innerHTML = '';
  }
}

async function refreshPauseState() {
  const { paused, until } = await api.getPauseState();
  const el = document.getElementById('pause-status');
  if (!paused) {
    el.textContent = 'Jogo não está pausado.';
  } else if (until) {
    const remaining = Math.max(0, Math.round((new Date(until) - Date.now()) / 1000));
    el.textContent = `Pausado — retoma automaticamente em ~${remaining}s.`;
  } else {
    el.textContent = 'Pausado indefinidamente — clica "Despausar" para retomar.';
  }
}

// Reverter N rondas repõe o estado logo a seguir à N-ésima ronda mais
// recente (backups[0] é a ronda atual/mais recente, por isso N conta a
// partir daí). Partilhado entre o botão principal e cada linha da lista.
async function performRevertRounds(rounds) {
  const statusEl = document.getElementById('revert-rounds-status');

  // Vai buscar a lista mais recente agora (o estado no ecrã pode ter até
  // 10s, ver o setInterval mais abaixo) para a confirmação mostrar sempre
  // a ronda real para onde se vai voltar, mesmo que uma ronda tenha
  // terminado entretanto.
  const { backups } = await api.getRoundBackups();
  const target = backups[rounds];
  if (!target) {
    statusEl.textContent = 'Não há histórico suficiente para reverter essa quantidade de rondas.';
    statusEl.className = 'warning';
    return;
  }
  if (!confirm(`Isto repõe o jogo tal como estava no fim da ronda ${target.round} (placar, dinheiro, equipamento) e continua a partir daí. Continuar?`)) return;

  try {
    const result = await api.revertRounds(rounds);
    showLiveFeedback(result);
    statusEl.textContent = `Revertido — o jogo voltou ao fim da ronda ${result.restoredToRound}.`;
    statusEl.className = 'hint';
  } catch (err) {
    showLiveFeedback({ applied: false, warning: err.message });
  } finally {
    refreshRoundBackupsStatus();
  }
}

function formatRelativeTime(mtimeMs) {
  const seconds = Math.max(0, Math.round((Date.now() - mtimeMs) / 1000));
  if (seconds < 60) return `há ${seconds}s`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.round(minutes / 60);
  return `há ${hours}h`;
}

function formatClockTime(ms) {
  if (!ms) return '';
  return new Date(ms).toLocaleString('pt-PT', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function escapeHtml(str) {
  return String(str).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// backups vem ordenado do mais recente (índice 0) para o mais antigo - o
// mesmo índice é o "nº de rondas a reverter" que a API espera. "info" (placar,
// mapa, jogadores) vem de ler o próprio ficheiro de backup - pode faltar se
// o ficheiro for de um formato inesperado (ver roundBackups.readRoundInfo).
function renderRoundBackupsList(backups) {
  const list = document.getElementById('round-backups-list');
  if (!backups.length) {
    list.innerHTML = '';
    return;
  }
  list.innerHTML = backups.map((b, i) => {
    const when = b.info?.timestampMs ? formatClockTime(b.info.timestampMs) : formatRelativeTime(b.mtimeMs);
    const label = i === 0
      ? `<span class="round-backup-label">Ronda <strong>${b.round}</strong> — ${when} — atual</span>`
      : `<span class="round-backup-label">Ronda <strong>${b.round}</strong> — ${when}</span>`;
    const action = i === 0
      ? ''
      : `<button type="button" class="danger" data-revert-rounds="${i}">Reverter até aqui (-${i})</button>`;

    let detail = '';
    if (b.info) {
      const parts = [];
      if (b.info.score) parts.push(`Placar ${b.info.score.team1}-${b.info.score.team2}`);
      if (b.info.map) parts.push(escapeHtml(b.info.map));
      if (b.info.players?.length) {
        parts.push(b.info.players.map((p) => `${escapeHtml(p.name)} ${p.kills}K/${p.deaths}D/${p.assists}A`).join(' · '));
      }
      if (parts.length) detail = `<div class="round-backup-detail">${parts.join(' · ')}</div>`;
    }

    let notes = '';
    if (b.revertPoints?.length) {
      notes += b.revertPoints.map((rp) => `<div class="round-backup-note revert-point">⟲ A partir daqui houve um retrocesso de ${rp.revertedRounds} ronda(s) (em ${formatClockTime(new Date(rp.at).getTime())})</div>`).join('');
    }
    if (b.resultsFromRevert) {
      notes += `<div class="round-backup-note revert-result">↩ Ronda resultante de um retrocesso para a ronda ${b.resultsFromRevert.toRound} (em ${formatClockTime(new Date(b.resultsFromRevert.at).getTime())})</div>`;
    }

    return `<div class="round-backup-row${i === 0 ? ' is-current' : ''}">`
      + `<div class="round-backup-row-header">${label}${action}</div>`
      + detail + notes
      + `</div>`;
  }).join('');
}

// Resumo de cada partida arquivada - expande para o detalhe ronda a ronda
// (mesmo formato de renderRoundBackupsList, mas sem botões de reverter: não
// há "reverter" para uma partida que já não está em curso).
function renderRoundArchivesList(archives) {
  const list = document.getElementById('round-archives-list');
  if (!archives.length) {
    list.innerHTML = '<p class="hint">Ainda não há partidas arquivadas.</p>';
    return;
  }
  list.innerHTML = archives.map((a) => {
    const when = a.endedAt ? formatClockTime(new Date(a.endedAt.replace(' ', 'T')).getTime()) : '';
    const score = a.finalScore ? `Placar final ${a.finalScore.team1}-${a.finalScore.team2}` : '';
    const demoLink = a.hasDemo
      ? `<a class="secondary button-like" href="/api/match/round-archives/${encodeURIComponent(a.id)}/demo">Descarregar demo</a>`
      : '';
    return `<div class="round-backup-row">
      <div class="round-backup-row-header">
        <span class="round-backup-label">${escapeHtml(a.map || 'mapa desconhecido')} — ${when} — ${a.rounds} ronda(s)${score ? ' — ' + score : ''}</span>
        <button type="button" class="secondary" data-expand-archive="${a.id}">Ver rondas</button>
        ${demoLink}
        <button type="button" class="danger" data-delete-archive="${a.id}" data-has-demo="${a.hasDemo ? '1' : ''}">Apagar</button>
      </div>
      <div id="archive-detail-${cssEscapeId(a.id)}" class="archive-detail hidden"></div>
    </div>`;
  }).join('');
}

// id vem do próprio sistema de ficheiros (timestamp+mapa) e pode ter
// caracteres que o CSS não aceita num seletor de id (":" não escapado, etc.)
// - usamos sempre querySelector/getElementById com isto, nunca o id em bruto.
function cssEscapeId(id) {
  return id.replace(/[^A-Za-z0-9_-]/g, '_');
}

async function toggleArchiveDetail(id) {
  const el = document.getElementById(`archive-detail-${cssEscapeId(id)}`);
  if (!el) return;
  if (!el.classList.contains('hidden')) {
    el.classList.add('hidden');
    return;
  }
  if (!el.dataset.loaded) {
    const { backups } = await api.getRoundArchiveDetail(id);
    el.innerHTML = backups.map((b) => {
      const when = b.info?.timestampMs ? formatClockTime(b.info.timestampMs) : '';
      let detail = '';
      if (b.info) {
        const parts = [];
        if (b.info.score) parts.push(`Placar ${b.info.score.team1}-${b.info.score.team2}`);
        if (b.info.players?.length) {
          parts.push(b.info.players.map((p) => `${escapeHtml(p.name)} ${p.kills}K/${p.deaths}D/${p.assists}A`).join(' · '));
        }
        if (parts.length) detail = `<div class="round-backup-detail">${parts.join(' · ')}</div>`;
      }
      return `<div class="round-backup-row">
        <div class="round-backup-row-header">
          <span class="round-backup-label">Ronda <strong>${b.round}</strong> — ${when}</span>
          <button type="button" class="caution" data-restore-archive-id="${id}" data-restore-archive-file="${b.file}">Recuperar e continuar daqui</button>
        </div>${detail}</div>`;
    }).join('');
    el.dataset.loaded = 'true';
  }
  el.classList.remove('hidden');
}

async function refreshRoundArchives() {
  const { archives } = await api.getRoundArchives();
  renderRoundArchivesList(archives);
}

async function refreshRoundBackupsStatus() {
  const el = document.getElementById('revert-rounds-status');
  const input = document.getElementById('revert-rounds-input');
  try {
    const { latestRound, earliestRound, maxRevertRounds, backups } = await api.getRoundBackups();
    if (latestRound === null) {
      el.textContent = 'Ainda sem backups de ronda guardados (fica disponível assim que a ronda atual terminar).';
      input.max = '';
    } else if (maxRevertRounds < 1) {
      el.textContent = `Só há 1 backup de ronda (ronda ${latestRound}) — precisa de pelo menos mais uma ronda terminada para poder reverter.`;
      input.max = '';
    } else {
      el.textContent = `Histórico disponível: ronda ${earliestRound} a ${latestRound} (podes reverter até ${maxRevertRounds} ronda${maxRevertRounds > 1 ? 's' : ''}).`;
      input.max = String(maxRevertRounds);
    }
    renderRoundBackupsList(backups);
  } catch (_) {
    el.textContent = '';
  }
}

async function loadMaps() {
  const { available, mapcycle } = await api.getMaps();

  // Datalist partilhado: sugere os mapas instalados, mas o campo é de texto
  // livre - aceita qualquer nome (workshop, comunidade, etc.), não só os
  // mapas oficiais da lista.
  let datalist = document.getElementById('map-options');
  if (!datalist) {
    datalist = document.createElement('datalist');
    datalist.id = 'map-options';
    document.body.appendChild(datalist);
  }
  datalist.innerHTML = available.map((m) => `<option value="${m}"></option>`).join('');

  const quickpickOptions = '<option value="">Mapas comuns...</option>' + available.map((m) => `<option value="${m}">${m}</option>`).join('');

  function wireQuickpick(select, input) {
    select.innerHTML = quickpickOptions;
    select.addEventListener('change', () => {
      if (select.value) input.value = select.value;
      select.value = '';
    });
  }

  const liveInput = document.getElementById('live-map-select');
  liveInput.setAttribute('list', 'map-options');
  if (!liveInput.value) liveInput.value = available[0] || '';
  wireQuickpick(document.querySelector('.map-quickpick[data-target="live-map-select"]'), liveInput);

  const editor = document.getElementById('mapcycle-editor');
  editor.innerHTML = mapcycle.map((m) => `
    <div class="live-row">
      <input type="text" class="mapcycle-select" list="map-options" value="${m}" placeholder="ex: de_dust2 ou workshop/123456/nome" />
      <select class="map-quickpick"></select>
      <button type="button" class="secondary mapcycle-remove">Remover</button>
    </div>
  `).join('') + '<button type="button" id="mapcycle-add" class="secondary">+ Adicionar mapa</button>';

  editor.querySelectorAll('.live-row').forEach((row) => {
    wireQuickpick(row.querySelector('.map-quickpick'), row.querySelector('.mapcycle-select'));
  });
  editor.querySelectorAll('.mapcycle-remove').forEach((btn) => btn.addEventListener('click', (e) => {
    e.target.closest('.live-row').remove();
  }));
  document.getElementById('mapcycle-add').addEventListener('click', () => {
    const row = document.createElement('div');
    row.className = 'live-row';
    row.innerHTML = `<input type="text" class="mapcycle-select" list="map-options" placeholder="ex: de_dust2 ou workshop/123456/nome" /><select class="map-quickpick"></select><button type="button" class="secondary mapcycle-remove">Remover</button>`;
    wireQuickpick(row.querySelector('.map-quickpick'), row.querySelector('.mapcycle-select'));
    row.querySelector('.mapcycle-remove').addEventListener('click', () => row.remove());
    editor.insertBefore(row, document.getElementById('mapcycle-add'));
  });
}

async function saveMapcycle() {
  const maps = [...document.querySelectorAll('.mapcycle-select')].map((s) => s.value);
  await api.setMapcycle(maps);
  alert('Rotação de mapas guardada.');
}

// Os modos base (Competitivo/Casual/Deathmatch/Custom) e os presets guardados
// aparecem juntos nestes dropdowns - um preset é só "o modo base + estas
// definições específicas", por isso faz sentido poder selecioná-lo
// diretamente aqui, tal como pedido. Valor "preset:<id>" distingue-os dos
// modos base (valor simples, ex. "competitive").
async function loadModes() {
  const [{ modes, activeMode, activePresetId }, { presets }] = await Promise.all([api.getModes(), api.getPresets()]);
  presetsCache = presets;
  const liveSelect = document.getElementById('mode-select');
  const settingsSelect = document.getElementById('settings-mode-select');
  const baseOptions = Object.entries(modes).map(([key, m]) => `<option value="${key}" ${!activePresetId && key === activeMode ? 'selected' : ''}>${m.label}</option>`).join('');
  const presetOptions = presets.map((p) => `<option value="preset:${p.id}" ${activePresetId === p.id ? 'selected' : ''}>★ ${p.name} (${settingsModeLabel(p.baseMode)})</option>`).join('');
  const options = `<optgroup label="Modos base">${baseOptions}</optgroup>`
    + (presets.length ? `<optgroup label="Presets guardados">${presetOptions}</optgroup>` : '');
  liveSelect.innerHTML = options;
  settingsSelect.innerHTML = options;
}

function fieldLiveTag(entry) {
  return entry.liveApplicable
    ? '<span class="live-tag">● aplica-se já, se o RCON estiver ativo</span>'
    : '<span class="restart-tag">● só no próximo arranque</span>';
}

function renderField(entry, currentValue) {
  const value = currentValue !== undefined ? currentValue : entry.default;
  let input;
  if (entry.type === 'bool') {
    input = `<select data-key="${entry.key}"><option value="true" ${value ? 'selected' : ''}>Sim</option><option value="false" ${!value ? 'selected' : ''}>Não</option></select>`;
  } else if (entry.type === 'enum') {
    input = `<select data-key="${entry.key}">${entry.enumValues.map((o) => `<option value="${o.value}" ${String(value) === String(o.value) ? 'selected' : ''}>${o.label}</option>`).join('')}</select>`;
  } else if (entry.type === 'int' || entry.type === 'float') {
    input = `<input type="number" data-key="${entry.key}" value="${value}" min="${entry.min ?? ''}" max="${entry.max ?? ''}" step="${entry.step ?? 1}" />`;
  } else {
    input = `<input type="text" data-key="${entry.key}" value="${value ?? ''}" />`;
  }
  const houseRuleTag = entry.houseRule ? ' <span class="houserule-tag">regra geral</span>' : '';
  return `<div class="field"><label>${entry.label} ${fieldLiveTag(entry)}${houseRuleTag}</label>${input}</div>`;
}

// Agrupa os campos pela "category" do registry (Tempo, Rondas, Economia...)
// e mantém a ordem em que essas categorias aparecem primeiro - não há lista
// hardcoded de categorias aqui, vem toda do registry.
function renderFieldsGrouped(fields, valueFor) {
  const order = [];
  const groups = new Map();
  fields.forEach((f) => {
    const cat = f.category || 'Outros';
    if (!groups.has(cat)) { groups.set(cat, []); order.push(cat); }
    groups.get(cat).push(f);
  });
  return order.map((cat) => `
    <div class="settings-category">
      <h3 class="settings-category-title">${cat}</h3>
      <div class="settings-grid">${groups.get(cat).map((f) => renderField(f, valueFor(f))).join('')}</div>
    </div>
  `).join('');
}

function readFieldValue(entry, el) {
  if (entry.type === 'bool') return el.value === 'true';
  if (entry.type === 'enum') return typeof entry.enumValues[0].value === 'number' ? Number(el.value) : el.value;
  if (entry.type === 'int') return Number(el.value);
  if (entry.type === 'float') return parseFloat(el.value);
  return el.value;
}

async function loadServerSettings() {
  const settings = await api.getServerSettings();
  const fields = convarsCache.convars.filter((c) => c.modes.includes('*') || c.houseRule);
  const form = document.getElementById('server-settings-form');
  form.innerHTML = renderFieldsGrouped(fields, (f) => (f.houseRule ? (settings.houseRules || {})[f.key] : settings[f.key]));
  document.getElementById('auto-clear-round-history').value = String(settings.autoClearRoundHistory !== false);
}

async function saveServerSettings() {
  const form = document.getElementById('server-settings-form');
  const fields = convarsCache.convars.filter((c) => c.modes.includes('*') || c.houseRule);
  const changes = {};
  fields.forEach((entry) => {
    const el = form.querySelector(`[data-key="${entry.key}"]`);
    if (el) changes[entry.key] = readFieldValue(entry, el);
  });
  changes.autoClearRoundHistory = document.getElementById('auto-clear-round-history').value === 'true';
  const result = await api.putServerSettings(changes);
  const feedback = document.getElementById('server-settings-feedback');
  feedback.textContent = result.warnings.length ? result.warnings.join(' ') : 'Guardado e aplicado.';
  feedback.className = result.warnings.length ? 'warning' : 'hint';
  refreshStatus();
}

// "value" é ou um modo base (ex. "competitive") ou "preset:<id>". Presets
// carregam os próprios overrides guardados diretamente (sem perguntar ao
// backend "quais são os efetivos agora"), porque editar um preset que não
// está ativo neste momento ainda deve mostrar o que está guardado nele.
async function loadModeSettings(value) {
  if (!value) return;
  const form = document.getElementById('mode-settings-form');
  const rawTextarea = document.getElementById('raw-overrides');

  if (value.startsWith('preset:')) {
    const presetId = value.slice('preset:'.length);
    const preset = presetsCache.find((p) => p.id === presetId);
    if (!preset) return;
    const fields = convarsCache.convars.filter((c) => !c.houseRule && !c.modes.includes('*') && c.modes.includes(preset.baseMode));
    form.innerHTML = renderFieldsGrouped(fields, (f) => preset.overrides[f.key]);
    form.dataset.mode = preset.baseMode;
    form.dataset.presetId = preset.id;
    form.dataset.dirty = 'false';
    form.querySelectorAll('input,select').forEach((el) => el.addEventListener('input', () => markModeDirty()));

    rawTextarea.value = Object.entries(preset.rawOverrides || {}).map(([k, v]) => `${k} ${v}`).join('\n');
    rawTextarea.dataset.mode = preset.baseMode;

    setModeBadge(`Preset: ${preset.name}`);
    document.getElementById('btn-update-preset').classList.remove('hidden');
    return;
  }

  const mode = value;
  const { fields, values, raw, activePresetId } = await api.getModeSettings(mode);
  form.innerHTML = renderFieldsGrouped(fields.filter((f) => !f.modes.includes('*')), (f) => values[f.key]);
  form.dataset.mode = mode;
  delete form.dataset.presetId;
  form.dataset.dirty = 'false';
  form.querySelectorAll('input,select').forEach((el) => el.addEventListener('input', () => markModeDirty()));

  rawTextarea.value = Object.entries(raw || {}).map(([k, v]) => `${k} ${v}`).join('\n');
  rawTextarea.dataset.mode = mode;

  document.getElementById('btn-update-preset').classList.add('hidden');
  if (activePresetId) {
    const preset = presetsCache.find((p) => p.id === activePresetId);
    setModeBadge(preset ? `A correr agora: preset "${preset.name}"` : 'A correr agora: preset');
  } else {
    setModeBadge('Standard (Valve)');
  }
}

function setModeBadge(text) {
  const badge = document.getElementById('mode-status-badge');
  badge.textContent = text;
  badge.className = 'badge running';
}

function markModeDirty() {
  const form = document.getElementById('mode-settings-form');
  form.dataset.dirty = 'true';
  const badge = document.getElementById('mode-status-badge');
  badge.textContent = form.dataset.presetId
    ? 'Editado — ainda não guardado neste preset (usa "Guardar neste preset" ou "Guardar como...")'
    : 'Custom (não guardado — Competitivo/Casual/Deathmatch nunca se alteram diretamente)';
  badge.className = 'badge unmanaged';
}

// Lê o estado atual do formulário (campos + avançado) tal como está no ecrã
// agora - é esta a fonte usada tanto por "Aplicar" como por "Guardar preset".
function collectCurrentModeState() {
  const form = document.getElementById('mode-settings-form');
  const mode = form.dataset.mode;
  const presetId = form.dataset.presetId || null;
  const fields = convarsCache.convars.filter((c) => !c.modes.includes('*'));
  const overrides = {};
  fields.forEach((entry) => {
    const el = form.querySelector(`[data-key="${entry.key}"]`);
    if (el) overrides[entry.key] = readFieldValue(entry, el);
  });
  const rawOverrides = {};
  document.getElementById('raw-overrides').value.split('\n').map((l) => l.trim()).filter(Boolean).forEach((line) => {
    const [key, ...rest] = line.split(/\s+/);
    if (key) rawOverrides[key] = rest.join(' ');
  });
  return { mode, presetId, overrides, rawOverrides };
}

async function saveAsPreset() {
  const { mode, overrides, rawOverrides } = collectCurrentModeState();
  const name = prompt('Nome para este preset (ex: "Torneio sexta-feira"):');
  if (!name) return;
  const result = await api.savePreset(name, mode, overrides, rawOverrides);
  await loadPresets();
  await loadModes();
  await loadModeSettings(`preset:${result.preset.id}`);
  document.getElementById('settings-mode-select').value = `preset:${result.preset.id}`;
  alert(`Preset "${name}" guardado${result.live ? ' e aplicado ao vivo.' : '.'}`);
}

// Atualiza (overwrite) o preset que está a ser editado agora, em vez de
// criar um novo com outro nome.
async function updateExistingPreset() {
  const { presetId, overrides, rawOverrides } = collectCurrentModeState();
  if (!presetId) return;
  const result = await api.updatePreset(presetId, overrides, rawOverrides);
  await loadPresets();
  document.getElementById('mode-settings-form').dataset.dirty = 'false';
  const feedback = document.getElementById('mode-settings-feedback');
  const parts = [`Preset atualizado${result.live ? ' e aplicado ao vivo (sem trocar de mapa).' : '.'}`];
  if (result.warnings?.length) parts.push(...result.warnings);
  feedback.textContent = parts.join(' ');
  feedback.className = result.warnings?.length ? 'warning' : 'hint';
}

async function loadPresets() {
  const { presets } = await api.getPresets();
  presetsCache = presets;
  const list = document.getElementById('presets-list');
  if (!presets.length) {
    list.innerHTML = '<p class="hint">Ainda não guardaste nenhum preset.</p>';
    return;
  }
  list.innerHTML = presets.map((p) => `
    <div class="live-row" data-id="${p.id}">
      <span>${p.name} <span class="hint">(${settingsModeLabel(p.baseMode)})</span></span>
      <button type="button" class="live preset-apply">Aplicar</button>
      <button type="button" class="danger preset-delete">Apagar</button>
    </div>
  `).join('');
  list.querySelectorAll('.preset-apply').forEach((btn) => btn.addEventListener('click', async (e) => {
    const id = e.target.closest('[data-id]').dataset.id;
    const preset = presets.find((p) => p.id === id);
    const result = await api.applyPreset(id);
    showLiveFeedback(result);
    refreshStatus();
    if (preset) {
      await loadModes();
      document.getElementById('settings-mode-select').value = `preset:${id}`;
      document.getElementById('mode-select').value = `preset:${id}`;
      loadModeSettings(`preset:${id}`);
    }
  }));
  list.querySelectorAll('.preset-delete').forEach((btn) => btn.addEventListener('click', async (e) => {
    const id = e.target.closest('[data-id]').dataset.id;
    if (!confirm('Apagar este preset?')) return;
    await api.deletePreset(id);
    await loadPresets();
    await loadModes();
  }));
}

function settingsModeLabel(mode) {
  return { competitive: 'Competitivo', casual: 'Casual', deathmatch: 'Deathmatch', custom: 'Custom' }[mode] || mode;
}

// Mostra o preset ativo (ex. "Competitivo — LAN rotativo") em vez de só o
// modo base, para não parecer que o preset nunca entrou em efeito.
function activeModeLabel(mode, activePresetId) {
  const base = settingsModeLabel(mode) || '-';
  if (!activePresetId) return base;
  const preset = presetsCache.find((p) => p.id === activePresetId);
  return preset ? `${base} — ${preset.name}` : base;
}

// "Aplicar": só ao vivo via RCON, nunca persiste. Se não for guardado como
// preset com nome, perde-se ao reiniciar o servidor ou o painel.
async function applyModeSettingsLive() {
  const { mode, overrides, rawOverrides } = collectCurrentModeState();
  const changes = { ...overrides, ...rawOverrides };
  const result = await api.applyModeLive(mode, changes);
  const feedback = document.getElementById('mode-settings-feedback');
  const parts = [];
  if (result.appliedLive.length) parts.push(`Aplicado ao vivo (não guardado): ${result.appliedLive.join(', ')}.`);
  if (result.warnings.length) parts.push(...result.warnings);
  feedback.textContent = parts.join(' ') || 'Nada para aplicar.';
  feedback.className = result.notApplied.length ? 'warning' : 'hint';
}
