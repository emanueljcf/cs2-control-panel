// Observa a pasta csgo/ e, sempre que o motor escreve um novo backup_round
// com número de ronda 0, confirma que uma partida nova acabou de começar e
// manda limpar o histórico da partida anterior (ver roundBackups.pruneOldMatches).
// É assim que "esse histórico fica limpo quando o jogo termina" acontece sem
// precisar de nenhum plugin nem de ler logs do motor: o próprio reinício da
// contagem de rondas É o sinal.
const fs = require('fs');
const paths = require('../config/paths');
const roundBackups = require('./roundBackups');

const DEBOUNCE_MS = 1500;
let timer = null;
let watcher = null;

function scheduleCheck() {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    timer = null;
    try { roundBackups.pruneOldMatches(); } catch (_) { /* melhor esforço */ }
  }, DEBOUNCE_MS);
}

function start() {
  if (watcher) return; // já a correr
  try {
    watcher = fs.watch(paths.CS2_CSGO_DIR, (eventType, filename) => {
      if (!filename) return; // alguns sistemas não dão o nome - ignora-se, perde-se só esta deteção
      const prefix = roundBackups.getPrefix();
      if (!prefix || !filename.toLowerCase().startsWith(prefix.toLowerCase())) return;
      scheduleCheck();
    });
    watcher.on('error', () => { watcher = null; }); // ex. pasta temporariamente inacessível - próximo start() tenta de novo
  } catch (_) {
    watcher = null; // pasta pode ainda não existir (CS2_ROOT não instalado) - sem drama
  }
}

module.exports = { start };
