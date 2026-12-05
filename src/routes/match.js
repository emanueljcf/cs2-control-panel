const express = require('express');
const rcon = require('../core/rcon');
const processManager = require('../core/processManager');
const roundBackups = require('../core/roundBackups');
const roundBackupArchive = require('../core/roundBackupArchive');
const revertLog = require('../core/revertLog');
const settingsStore = require('../core/settingsStore');

const router = express.Router();

function liveOnly(handler) {
  return async (req, res) => {
    const status = processManager.isRunning();
    if (!status.running || !rcon.isConfigured()) {
      return res.status(409).json({
        applied: false,
        warning: 'Esta ação só funciona com o servidor a correr e o RCON ativo (ativa a password RCON e reinicia uma vez).',
      });
    }
    try {
      await handler(req, res);
    } catch (err) {
      res.status(502).json({ applied: false, error: err.message });
    }
  };
}

// Ao vivo: reinicia o match no mesmo mapa, zera o placar, ninguém é desconectado.
router.post('/restart', liveOnly(async (req, res) => {
  const delay = Number(req.body?.delaySeconds ?? 3);
  await rcon.restartMatch(delay);
  res.json({ applied: true, live: true });
}));

// Ao vivo: zera o placar, avisa no chat e arranca a ronda de faca - ver
// rcon.startKnifeRound para os limites (compra de armas e troca de lado
// continuam a ser à honra/manuais, o motor não dá para automatizar isso).
router.post('/knife-round', liveOnly(async (req, res) => {
  const delay = Number(req.body?.delaySeconds ?? 3);
  await rcon.startKnifeRound(delay);
  res.json({ applied: true, live: true });
}));

// Ao vivo: reinicia só a ronda atual.
router.post('/restart-round', liveOnly(async (req, res) => {
  const delay = Number(req.body?.delaySeconds ?? 3);
  await rcon.restartRound(delay);
  res.json({ applied: true, live: true });
}));

// Lista os backups de ronda disponíveis (um por ronda terminada, gravados
// automaticamente pelo motor - ver mp_backup_round_file), da mais recente
// para a mais antiga. Não exige o servidor a correr: útil para a UI mostrar
// o histórico mesmo parado.
router.get('/round-backups', (req, res) => {
  const backups = roundBackups.annotateReverts(roundBackups.list());
  // maxRevertRounds: é preciso o backup ANTERIOR ao mais recente para poder
  // reverter 1 ronda - com só 1 backup na lista não há nenhum sítio para
  // onde voltar.
  res.json({
    backups,
    latestRound: backups.length ? backups[0].round : null,
    earliestRound: backups.length ? backups[backups.length - 1].round : null,
    maxRevertRounds: Math.max(0, backups.length - 1),
  });
});

// Partidas anteriores: cada uma que terminou (fim do servidor ou início de
// uma partida nova) fica arquivada aqui em vez de apagada - ver
// roundBackupArchive.js. Não exige o servidor a correr.
router.get('/round-archives', (req, res) => {
  res.json({ archives: roundBackupArchive.listArchives() });
});

// Detalhe ronda a ronda de uma partida arquivada (só para ver - não há
// "reverter" para uma partida que já não está a correr).
router.get('/round-archives/:id', (req, res) => {
  const backups = roundBackupArchive.getArchive(req.params.id);
  if (!backups) return res.status(404).json({ error: 'Partida arquivada não encontrada.' });
  res.json({ backups });
});

// Demo GOTV desta partida arquivada (se tiver sido gravada - ver tv_autorecord
// em Definições > GOTV/Demos). Correspondida por hora de arquivo em
// roundBackupArchive.archiveMatch(), não há garantia de existir.
router.get('/round-archives/:id/demo', (req, res) => {
  const demoPath = roundBackupArchive.getArchiveDemoPath(req.params.id);
  if (!demoPath) return res.status(404).json({ error: 'Não há demo gravada para esta partida.' });
  res.download(demoPath);
});

// [destrutivo, só por pedido explícito do utilizador] apaga uma partida
// arquivada - esta é a única forma de qualquer histórico de rondas
// desaparecer de vez; tudo o resto arquiva, nunca apaga sozinho.
router.delete('/round-archives/:id', (req, res) => {
  try {
    const result = roundBackupArchive.deleteArchive(req.params.id, { keepDemo: Boolean(req.body?.keepDemo) });
    if (!result) return res.status(404).json({ error: 'Partida arquivada não encontrada.' });
    res.json(result);
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Ao vivo: recupera uma ronda específica de uma partida já arquivada e
// continua o jogo a partir daí (placar, dinheiro, equipamento), tal como
// "reverter rondas" faz para a partida atual - a única diferença é que o
// alvo vem de uma partida que já tinha terminado. Exige estar no MESMO mapa
// dessa ronda arquivada (as posições/equipamento gravados só fazem sentido
// nesse mapa) - se o servidor estiver noutro mapa, é preciso mudar de mapa
// primeiro (aba Mapas) e só depois tentar isto.
router.post('/round-archives/:id/restore', liveOnly(async (req, res) => {
  const { id } = req.params;
  const { file } = req.body || {};
  if (!file) {
    return res.status(400).json({ applied: false, error: 'Falta indicar qual ronda recuperar.' });
  }

  const archived = roundBackupArchive.getArchive(id);
  if (!archived) return res.status(404).json({ applied: false, error: 'Partida arquivada não encontrada.' });
  const target = archived.find((b) => b.file === file);
  if (!target) return res.status(404).json({ applied: false, error: 'Essa ronda não existe nessa partida arquivada.' });

  const server = settingsStore.getServer();
  if (target.info?.map && server.activeMap && target.info.map !== server.activeMap) {
    return res.status(409).json({
      applied: false,
      error: `Esta ronda é do mapa "${target.info.map}", mas o servidor está agora no mapa "${server.activeMap}". Muda para "${target.info.map}" primeiro (aba Mapas) e tenta de novo.`,
    });
  }

  const restored = roundBackupArchive.restoreRoundToLive(id, file);
  if (!restored) return res.status(404).json({ applied: false, error: 'Ficheiro dessa ronda já não existe no arquivo.' });

  await rcon.restoreRoundBackup(restored.file);
  revertLog.addEntry({ revertedRounds: null, toRound: target.round, toRoundFile: restored.file });
  res.json({ applied: true, live: true, restoredToRound: target.round, map: target.info?.map || null });
}));

// Ao vivo: reverte N rondas - repõe o estado logo depois da N-ésima ronda
// mais recente ter terminado (placar, dinheiro, equipamento) e o jogo
// continua a partir daí, como se as últimas N rondas nunca tivessem
// acontecido. O alvo é escolhido pela ORDEM dos backups (mais recente
// primeiro, ver roundBackups.list), nunca por aritmética sobre o número de
// ronda - ficheiros de partidas/mapas anteriores (nunca apagados pelo
// motor) podem ter números de ronda mais altos sem serem os mais recentes.
// Depende dos backups nativos do motor existirem para esse intervalo (ver
// convar houseRule "mp_backup_round_file" nas Definições).
router.post('/revert-rounds', liveOnly(async (req, res) => {
  const rounds = Number(req.body?.rounds ?? 1);
  if (!Number.isInteger(rounds) || rounds < 1) {
    return res.status(400).json({ applied: false, error: 'Número de rondas a reverter tem de ser um número inteiro >= 1.' });
  }

  const backups = roundBackups.list();
  if (backups.length === 0) {
    return res.status(409).json({
      applied: false,
      error: 'Ainda não há backups de ronda disponíveis. Confirma que a regra "Prefixo dos backups automáticos de ronda" está ativa nas Definições e que já terminou pelo menos uma ronda desde então.',
    });
  }

  const target = backups[rounds];
  if (!target) {
    const maxRevertRounds = backups.length - 1;
    return res.status(409).json({
      applied: false,
      error: maxRevertRounds > 0
        ? `Só há histórico para reverter até ${maxRevertRounds} ronda(s) a partir daqui.`
        : 'Só há um backup de ronda disponível - não há mais nenhum para onde voltar.',
    });
  }

  await rcon.restoreRoundBackup(target.file);
  // Fica registado aqui (o motor não guarda isto em lado nenhum) para a
  // lista do painel poder marcar depois tanto esta ronda-destino como a
  // ronda nova que vier a seguir - ver roundBackups.annotateReverts.
  revertLog.addEntry({ revertedRounds: rounds, toRound: target.round, toRoundFile: target.file });
  res.json({ applied: true, live: true, revertedRounds: rounds, restoredToRound: target.round });
}));

// Ao vivo: repõe o jogo tal como estava mesmo antes do prolongamento
// começar (placar do fim do tempo regulamentar, ex. 12-12), descartando
// as rondas de prolongamento já jogadas - ver roundBackups.findOvertimeStart.
router.post('/restart-from-overtime', liveOnly(async (req, res) => {
  const target = roundBackups.findOvertimeStart();
  if (!target) {
    return res.status(409).json({
      applied: false,
      error: 'A partida ainda não chegou ao prolongamento - não há nada para reiniciar.',
    });
  }

  await rcon.restoreRoundBackup(target.file);
  const revertedRounds = roundBackups.list().findIndex((b) => b.file === target.file);
  revertLog.addEntry({ revertedRounds, toRound: target.round, toRoundFile: target.file });
  res.json({ applied: true, live: true, restoredToRound: target.round });
}));

// Ao vivo: reset completo - placar a zero e volta ao aquecimento, como se o
// mapa tivesse acabado de carregar (aguarda de novo a houseRule de nº de
// jogadores antes de o jogo arrancar sozinho).
router.post('/reset-to-warmup', liveOnly(async (req, res) => {
  await rcon.resetToWarmup();
  res.json({ applied: true, live: true });
}));

// Estado da pausa - vive só em memória deste processo (como o runtime do
// servidor); se o painel for reiniciado a meio de uma pausa temporizada,
// o temporizador perde-se e a pausa fica indeterminada até se despausar
// manualmente.
let pauseState = { paused: false, until: null, timer: null };

function clearPauseTimer() {
  if (pauseState.timer) clearTimeout(pauseState.timer);
  pauseState = { paused: false, until: null, timer: null };
}

router.get('/pause-state', (req, res) => {
  res.json({ paused: pauseState.paused, until: pauseState.until });
});

// Ao vivo: pausa o jogo na próxima freeze time. Sem durationSeconds = fica
// pausado indefinidamente até alguém clicar "Despausar". Com
// durationSeconds = retoma automaticamente passado esse tempo.
router.post('/pause', liveOnly(async (req, res) => {
  const durationSeconds = req.body?.durationSeconds ? Number(req.body.durationSeconds) : null;
  await rcon.pauseMatch();
  clearPauseTimer();
  pauseState.paused = true;

  if (durationSeconds && durationSeconds > 0) {
    pauseState.until = new Date(Date.now() + durationSeconds * 1000).toISOString();
    pauseState.timer = setTimeout(async () => {
      try { await rcon.unpauseMatch(); } catch (_) { /* servidor pode ja ter parado */ }
      clearPauseTimer();
    }, durationSeconds * 1000);
  } else {
    pauseState.until = null;
  }

  res.json({ applied: true, live: true, paused: true, until: pauseState.until });
}));

// Ao vivo: despausa manualmente (cancela qualquer temporizador pendente).
router.post('/unpause', liveOnly(async (req, res) => {
  await rcon.unpauseMatch();
  clearPauseTimer();
  res.json({ applied: true, live: true, paused: false });
}));

module.exports = router;
