const fs = require('fs');
const path = require('path');
const paths = require('../config/paths');
const registry = require('./convarRegistry');

function atomicWriteJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, filePath);
}

function readJson(filePath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT' && fallback !== undefined) return fallback;
    throw err;
  }
}

const GAME_TYPE_MODE = {
  casual: { gameType: 0, gameMode: 0, label: 'Casual' },
  competitive: { gameType: 0, gameMode: 1, label: 'Competitivo' },
  deathmatch: { gameType: 1, gameMode: 2, label: 'Deathmatch' },
  custom: { gameType: 3, gameMode: 0, label: 'Custom' },
};

function defaultModeJson(mode) {
  const meta = GAME_TYPE_MODE[mode];
  return { ...meta, overrides: {}, rawOverrides: {} };
}

function getMode(mode) {
  const file = path.join(paths.GAMEMODES_DIR, `${mode}.json`);
  return readJson(file, defaultModeJson(mode));
}

function setMode(mode, data) {
  const file = path.join(paths.GAMEMODES_DIR, `${mode}.json`);
  atomicWriteJson(file, data);
}

function getAllModes() {
  return Object.fromEntries(Object.keys(GAME_TYPE_MODE).map((m) => [m, getMode(m)]));
}

function defaultServerJson() {
  return {
    hostname: 'Servidor LAN CS2',
    maxplayers: 15,
    port: paths.CS2_GAME_PORT,
    sv_lan: 1,
    sv_password: '',
    rcon_password: '',
    activeMode: 'competitive',
    activeMap: 'de_dust2',
    mapcycle: ['de_dust2', 'de_inferno', 'de_cache', 'de_mirage'],
    // null = a usar as regras standard (sem personalizacao) desse modo.
    // Qualquer edicao que nao corresponda a um preset guardado mostra-se
    // na UI como "Custom" ate ser guardada com um nome.
    activePresetId: null,
    // Regras gerais do servidor (ver convarRegistry.houseRule) - aplicam-se
    // sempre, em todos os modos/presets, por cima de tudo o resto.
    houseRules: {},
    // Não é um convar do motor (não vai para nenhum .cfg) - é só o painel a
    // decidir se apaga os backups de ronda da partida anterior assim que vê
    // uma partida nova começar, e todos quando o servidor é desligado (ver
    // roundBackups.pruneOldMatches/clearAll).
    autoClearRoundHistory: true,
  };
}

// Preenche com o default do registry qualquer convar global (modes: ['*'])
// que ainda não exista no server.json guardado - acontece sempre que se
// acrescenta um novo convar global aqui depois de já haver ficheiros
// server.<env>.json antigos em disco (ex. tv_enable/tv_autorecord/tv_port
// acrescentados numa sessão posterior à criação do ficheiro).
function getServer() {
  const server = readJson(paths.SERVER_JSON, defaultServerJson());
  for (const entry of registry.CONVARS) {
    if (entry.modes.includes('*') && !(entry.key in server)) {
      server[entry.key] = entry.default;
    }
  }
  return server;
}

function setServer(data) {
  atomicWriteJson(paths.SERVER_JSON, data);
}

// Aplica um conjunto de alterações {key: value} a um modo, validando contra o
// registry. Devolve {applied, rejected} — não escreve nada em disco sozinho,
// quem chama decide quando persistir via setMode().
function mergeModeOverrides(modeData, changes) {
  const applied = {};
  const rejected = [];
  for (const [key, value] of Object.entries(changes)) {
    const entry = registry.get(key);
    if (entry) {
      modeData.overrides[key] = value;
      applied[key] = value;
    } else {
      modeData.rawOverrides[key] = value;
      applied[key] = value;
    }
  }
  return { modeData, applied, rejected };
}

// --- Presets guardados (biblioteca de regras com nome, reutilizavel) ---
// Cada preset {id, name, baseMode, overrides, rawOverrides, createdAt}.
// "Custom" nao e um preset fixo - e o estado transitorio de qualquer modo
// base cujos overrides atuais nao correspondem a nenhum preset guardado
// (incluindo o estado "standard", que e overrides={}).

function getPresets() {
  return readJson(paths.PRESETS_JSON, []);
}

function savePreset({ name, baseMode, overrides, rawOverrides }) {
  if (!GAME_TYPE_MODE[baseMode]) throw new Error(`baseMode invalido: ${baseMode}`);
  const presets = getPresets();
  const id = `${baseMode}-${Date.now()}`;
  const preset = { id, name, baseMode, overrides: overrides || {}, rawOverrides: rawOverrides || {}, createdAt: new Date().toISOString() };
  presets.push(preset);
  atomicWriteJson(paths.PRESETS_JSON, presets);
  return preset;
}

// Atualiza (overwrite) um preset já existente com novos overrides - mantém
// id/name/baseMode. Ao contrário de savePreset, não cria uma entrada nova.
function updatePreset(id, { overrides, rawOverrides }) {
  const presets = getPresets();
  const idx = presets.findIndex((p) => p.id === id);
  if (idx === -1) return null;
  presets[idx] = { ...presets[idx], overrides: overrides || {}, rawOverrides: rawOverrides || {} };
  atomicWriteJson(paths.PRESETS_JSON, presets);
  return presets[idx];
}

function deletePreset(id) {
  const presets = getPresets().filter((p) => p.id !== id);
  atomicWriteJson(paths.PRESETS_JSON, presets);
}

function getPreset(id) {
  return getPresets().find((p) => p.id === id);
}

// Compara os overrides atuais de um modo com os de um preset (ou com o
// standard, quando presetId é null) para decidir se o estado é "Custom".
function matchesPreset(mode, presetId) {
  const modeData = getMode(mode);
  const baseline = presetId ? getPreset(presetId) : { overrides: {}, rawOverrides: {} };
  if (!baseline) return false;
  return JSON.stringify(modeData.overrides) === JSON.stringify(baseline.overrides)
    && JSON.stringify(modeData.rawOverrides) === JSON.stringify(baseline.rawOverrides);
}

// Competitivo/Casual/Deathmatch/Custom nunca são editados diretamente - os
// seus ficheiros <mode>.json ficam sempre "puros" (overrides={}). A única
// forma de um modo deixar de ser standard é ter um preset guardado com nome
// ativo (server.activePresetId, só válido quando server.activeMode===mode).
// Edições pontuais nos campos só se aplicam ao vivo via RCON (ver
// routes/settings.js) e nunca chegam aqui - por isso isto é a ÚNICA fonte
// usada para gerar os .cfg (ver cfgGenerator.generateMode).
function getEffectiveOverrides(mode) {
  const server = getServer();
  let overrides = {};
  let rawOverrides = {};
  if (server.activeMode === mode && server.activePresetId) {
    const preset = getPreset(server.activePresetId);
    if (preset) {
      overrides = { ...preset.overrides };
      rawOverrides = { ...preset.rawOverrides };
    }
  }
  // Regras gerais do servidor ganham sempre a qualquer preset.
  overrides = { ...overrides, ...(server.houseRules || {}) };
  return { overrides, rawOverrides };
}

module.exports = {
  GAME_TYPE_MODE,
  getMode,
  setMode,
  getAllModes,
  getServer,
  setServer,
  mergeModeOverrides,
  atomicWriteJson,
  readJson,
  getPresets,
  savePreset,
  updatePreset,
  deletePreset,
  getPreset,
  matchesPreset,
  getEffectiveOverrides,
};
