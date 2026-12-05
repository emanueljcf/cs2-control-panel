// Afinações do MatchZy escolhidas no painel - persistem em disco (para
// sobreviver a um restart e a uma atualização do próprio MatchZy, que
// sobrescreve cfg/MatchZy/config.cfg mas nunca config_override.cfg) e
// aplicam-se ao vivo via RCON quando o plugin já está carregado.
const fs = require('fs');
const path = require('path');
const paths = require('../config/paths');
const settingsStore = require('./settingsStore');
const registry = require('./matchzyRegistry');
const rcon = require('./rcon');
const mods = require('./mods');

const GENERATED_HEADER = '// GERADO PELO CS2 CONTROL PANEL - NAO EDITAR MANUALMENTE\n// MatchZy exec primeiro config.cfg (sobrescrito a cada update do plugin) e so depois este ficheiro.\n\n';

function getStoredSettings() {
  return settingsStore.readJson(paths.MATCHZY_SETTINGS_JSON, {});
}

function getSettings() {
  const stored = getStoredSettings();
  const values = {};
  for (const entry of registry.MATCHZY_CONVARS) {
    values[entry.key] = entry.key in stored ? stored[entry.key] : entry.default;
  }
  return values;
}

function formatValue(entry, value) {
  if (entry.type === 'bool') return value ? 'true' : 'false';
  if (entry.type === 'string') return /\s/.test(String(value)) ? `"${value}"` : String(value);
  return String(value);
}

function writeConfigOverride(values) {
  const lines = registry.MATCHZY_CONVARS.map((entry) => `${entry.key} ${formatValue(entry, values[entry.key])}`);
  const body = GENERATED_HEADER + lines.join('\n') + '\n';
  fs.mkdirSync(path.dirname(paths.CS2_MATCHZY_CFG_OVERRIDE), { recursive: true });
  fs.writeFileSync(paths.CS2_MATCHZY_CFG_OVERRIDE, body, 'utf8');
}

// Grava as alterações, regenera o config_override.cfg (para o próximo
// arranque/reload) e, se o MatchZy já estiver carregado nesta sessão,
// aplica também ao vivo via RCON - tal como routes/server.js faz para os
// outros convars.
async function applyChanges(changes) {
  const stored = getStoredSettings();
  const appliedLive = [];
  const warnings = [];

  for (const [key, value] of Object.entries(changes)) {
    if (!registry.get(key)) continue; // ignora chaves desconhecidas, nunca grava lixo
    stored[key] = value;
  }
  settingsStore.atomicWriteJson(paths.MATCHZY_SETTINGS_JSON, stored);
  writeConfigOverride(getSettings());

  const status = await mods.liveStatus();
  if (status.metaActive && status.matchzyLoaded) {
    for (const [key, value] of Object.entries(changes)) {
      const entry = registry.get(key);
      if (!entry) continue;
      try {
        await rcon.setConvar(key, entry.type === 'bool' ? (value ? 1 : 0) : value);
        appliedLive.push(key);
      } catch (err) {
        warnings.push(`${key}: não aplicado ao vivo (${err.message}) - fica para o próximo load do MatchZy.`);
      }
    }
  } else {
    warnings.push('MatchZy não está ligado nesta sessão - guardado, aplica-se na próxima vez que for ligado.');
  }

  return { appliedLive, warnings };
}

module.exports = { getSettings, applyChanges, writeConfigOverride };
