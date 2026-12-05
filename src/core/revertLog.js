const paths = require('../config/paths');
const settingsStore = require('./settingsStore');

// Histórico próprio de reversões aplicadas pelo painel - o motor não guarda
// isto em lado nenhum. Serve para roundBackups.annotateReverts anotar, no
// histórico de rondas, tanto o ponto exato para onde se reverteu como a
// ronda nova que resultou daí (que pode reutilizar um número de ronda já
// usado antes do retrocesso, já que o motor conta as rondas a partir do
// ponto restaurado).
function getLog() {
  return settingsStore.readJson(paths.ROUND_REVERTS_JSON, []);
}

function addEntry({ revertedRounds, toRound, toRoundFile }) {
  const log = getLog();
  const entry = {
    id: `revert-${Date.now()}`,
    at: new Date().toISOString(),
    revertedRounds,
    toRound,
    toRoundFile,
  };
  log.push(entry);
  settingsStore.atomicWriteJson(paths.ROUND_REVERTS_JSON, log);
  return entry;
}

function clear() {
  settingsStore.atomicWriteJson(paths.ROUND_REVERTS_JSON, []);
}

module.exports = { getLog, addEntry, clear };
