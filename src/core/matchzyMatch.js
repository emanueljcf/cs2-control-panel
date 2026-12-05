// Relatório, só para ver, da partida que o MatchZy está a gerir sozinho
// quando "Modo ao carregar o plugin" está em "Modo de partida" (ver
// matchzyRegistry.js) - nessa altura ele grava os backups de ronda com o
// nome dele ("matchzy_<id>_<mapa>_roundNN.txt", mesmo formato KeyValues do
// motor - confirmado nesta sessão, reusa-se readRoundInfo sem alterações) e
// as demos (pasta MatchZy/, ver matchzy_demo_path/matchzy_demo_name_format
// no config.cfg), em vez do nome configurado em Definições que
// roundBackups.js sabe ler. Por isso o painel não os vê lá - este módulo é
// só para os mostrar; nunca oferece reverter/restaurar a partir daqui, por
// o painel não ter controlo nenhum sobre o estado interno do MatchZy
// enquanto este estiver a gerir a partida (só "Adormecido" devolve esse
// controlo - ver docs no separador Mods).
const fs = require('fs');
const path = require('path');
const paths = require('../config/paths');
const { readRoundInfo } = require('./roundBackupFile');

const ROUND_PATTERN = /^matchzy_.+?round(\d+)\.[A-Za-z0-9]+$/i;
const DEMO_PATTERN = /\.dem$/i;

function listRounds() {
  let names;
  try {
    names = fs.readdirSync(paths.CS2_CSGO_DIR);
  } catch (_) {
    return [];
  }
  const rounds = [];
  for (const name of names) {
    const match = name.match(ROUND_PATTERN);
    if (!match) continue;
    const filePath = path.join(paths.CS2_CSGO_DIR, name);
    let mtimeMs = 0;
    try { mtimeMs = fs.statSync(filePath).mtimeMs; } catch (_) { /* removido entre o readdir e o stat */ }
    rounds.push({ round: Number(match[1]), file: name, mtimeMs, info: readRoundInfo(filePath) });
  }
  rounds.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return rounds;
}

function listDemos() {
  let names;
  try {
    names = fs.readdirSync(paths.CS2_MATCHZY_DEMO_DIR);
  } catch (_) {
    return [];
  }
  const demos = [];
  for (const name of names) {
    if (!DEMO_PATTERN.test(name)) continue;
    const filePath = path.join(paths.CS2_MATCHZY_DEMO_DIR, name);
    try {
      const st = fs.statSync(filePath);
      demos.push({ file: name, mtimeMs: st.mtimeMs, sizeBytes: st.size });
    } catch (_) { /* removido entre o readdir e o stat */ }
  }
  demos.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return demos;
}

function getReport() {
  return { rounds: listRounds(), demos: listDemos() };
}

// Caminho absoluto de uma demo, só se o nome bater certo com um ficheiro que
// está mesmo lá agora (nunca confia à cegas no nome pedido - ver
// routes/mods.js GET /matchzy/demo/:file).
function getDemoPath(file) {
  const found = listDemos().find((d) => d.file === file);
  return found ? path.join(paths.CS2_MATCHZY_DEMO_DIR, found.file) : null;
}

module.exports = { getReport, getDemoPath };
