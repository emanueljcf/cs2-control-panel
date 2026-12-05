// Verifica/descarrega novas versões de MetaMod:Source + CounterStrikeSharp +
// MatchZy a partir dos releases do GitHub - mesma lógica de "verificar" e
// "atualizar" que já existe para o próprio CS2 (ver steamUpdate.js), mas
// aqui a fonte é o GitHub em vez do Steam. Nunca reinicia o cs2.exe: só
// troca ficheiros em disco (mods-cache/ + os instalados), tal como
// mods.install() - ver routes/mods.js POST /restart-to-activate para
// terminar de ativar depois.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const paths = require('../config/paths');
const settingsStore = require('./settingsStore');
const mods = require('./mods');

const VERSIONS_JSON = path.join(paths.MODS_CACHE_DIR, 'installed-versions.json');

// Validado nesta sessão (ver mods-cache/VERSIONS.txt): a variante
// "with-runtime" do CounterStrikeSharp e a build simples (sem bundle) do
// MatchZy, sem o CSS dele próprio embrulhado - já temos o nosso.
//
// MetaMod é especial: o branch 2.0.x (o único compatível com CS2/Source2)
// vive inteiro marcado "prerelease" no GitHub - o endpoint "releases/latest"
// ignora prereleases e devolve a branch 1.x estável (para jogos Source 1,
// incompatível com CS2!). Confirmado nesta sessão. Por isso o MetaMod usa
// tagFilter em vez de /releases/latest - lista todos os releases e apanha o
// mais recente cuja tag começa por "2.0.0.".
const SOURCES = {
  metamod: { label: 'MetaMod:Source', repo: 'alliedmodders/metamod-source', assetMatch: /windows\.zip$/i, cacheSubdir: 'metamod', tagFilter: /^2\.0\.0\./ },
  counterstrikesharp: { label: 'CounterStrikeSharp', repo: 'roflmuffin/CounterStrikeSharp', assetMatch: /with-runtime-windows.*\.zip$/i, cacheSubdir: 'counterstrikesharp' },
  matchzy: { label: 'MatchZy', repo: 'shobhit-pathak/MatchZy', assetMatch: /^MatchZy-[\d.]+\.zip$/i, cacheSubdir: 'matchzy' },
};

function normalizeTag(tag) {
  return String(tag || '').replace(/^v/i, '');
}

function readInstalledVersions() {
  return settingsStore.readJson(VERSIONS_JSON, {});
}

function writeInstalledVersions(data) {
  settingsStore.atomicWriteJson(VERSIONS_JSON, data);
}

async function githubFetch(url) {
  const res = await fetch(url, {
    headers: { 'User-Agent': 'cs2-control-panel', Accept: 'application/vnd.github+json' },
  });
  if (!res.ok) throw new Error(`GitHub: HTTP ${res.status} em ${url}`);
  return res.json();
}

// Para a maioria dos mods, "releases/latest" (só não-prerelease, não-draft)
// chega. Com tagFilter definido, lista os releases e escolhe o mais recente
// (GitHub devolve-os por data, mais recente primeiro) cuja tag combina -
// usado só pelo MetaMod, ver nota acima.
async function fetchLatestRelease(src) {
  if (!src.tagFilter) {
    return githubFetch(`https://api.github.com/repos/${src.repo}/releases/latest`);
  }
  const list = await githubFetch(`https://api.github.com/repos/${src.repo}/releases?per_page=20`);
  const match = list.find((r) => src.tagFilter.test(r.tag_name));
  if (!match) throw new Error(`Nenhum release de ${src.label} corresponde ao padrão esperado.`);
  return match;
}

// Só leitura - nunca descarrega nada.
async function checkForUpdates() {
  const installed = readInstalledVersions();
  const results = {};
  for (const [key, src] of Object.entries(SOURCES)) {
    try {
      const release = await fetchLatestRelease(src);
      const latestVersion = release.tag_name;
      const installedVersion = installed[key] || null;
      results[key] = {
        label: src.label,
        installedVersion,
        latestVersion,
        upToDate: Boolean(installedVersion) && normalizeTag(installedVersion) === normalizeTag(latestVersion),
      };
    } catch (err) {
      results[key] = { label: src.label, installedVersion: installed[key] || null, latestVersion: null, error: err.message };
    }
  }
  return results;
}

function extractZip(zipPath, destDir) {
  execFileSync('powershell.exe', [
    '-NoProfile', '-NonInteractive', '-Command',
    `Expand-Archive -Path '${zipPath}' -DestinationPath '${destDir}' -Force`,
  ], { timeout: 60000 });
}

// Descarrega o asset Windows mais recente de um mod e substitui a cópia
// local em mods-cache/<cacheSubdir>/ por completo (limpa antes de extrair,
// para nunca misturar ficheiros de versões diferentes).
async function downloadAndStage(key) {
  const src = SOURCES[key];
  const release = await fetchLatestRelease(src);
  const asset = (release.assets || []).find((a) => src.assetMatch.test(a.name));
  if (!asset) throw new Error(`Nenhum ficheiro Windows encontrado no último release de ${src.label}.`);

  const res = await fetch(asset.browser_download_url);
  if (!res.ok) throw new Error(`Download de ${src.label} falhou (HTTP ${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());

  const tmpZip = path.join(paths.MODS_CACHE_DIR, `_tmp-${key}-${Date.now()}.zip`);
  fs.mkdirSync(paths.MODS_CACHE_DIR, { recursive: true });
  fs.writeFileSync(tmpZip, buf);

  const destDir = path.join(paths.MODS_CACHE_DIR, src.cacheSubdir);
  fs.rmSync(destDir, { recursive: true, force: true });
  fs.mkdirSync(destDir, { recursive: true });
  try {
    extractZip(tmpZip, destDir);
  } finally {
    fs.unlinkSync(tmpZip);
  }
  return release.tag_name;
}

// Estado em memória do ciclo de atualização, tal como steamUpdate.js - a UI
// faz polling disto para mostrar progresso.
let updateState = { running: false, phase: null, error: null, startedAt: null, finishedAt: null, skippedFiles: [] };

function getUpdateState() {
  return updateState;
}

// [nunca toca no processo cs2.exe - só ficheiros] Descarrega a última
// versão de cada mod e reinstala (mods.install() tolera ficheiros trancados
// se o cs2.exe já os tiver em memória - fica pendente para o próximo
// restart, exatamente como uma primeira instalação). Corre em segundo
// plano - ver getUpdateState().
async function runUpdate() {
  if (updateState.running) throw new Error('Já há uma atualização em curso.');
  updateState = { running: true, phase: 'downloading', error: null, startedAt: new Date().toISOString(), finishedAt: null, skippedFiles: [] };

  try {
    const installed = readInstalledVersions();
    for (const key of Object.keys(SOURCES)) {
      const tag = await downloadAndStage(key);
      installed[key] = tag;
    }
    writeInstalledVersions(installed);

    updateState.phase = 'installing';
    const result = mods.install();
    updateState.skippedFiles = result.skippedFiles;

    updateState.phase = 'done';
  } catch (err) {
    updateState.phase = 'error';
    updateState.error = err.message;
  } finally {
    updateState.running = false;
    updateState.finishedAt = new Date().toISOString();
  }
}

module.exports = { checkForUpdates, runUpdate, getUpdateState, readInstalledVersions, writeInstalledVersions };
