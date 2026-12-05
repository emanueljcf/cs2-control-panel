// Guarda partidas já terminadas em vez de as apagar: cada chamada a
// archiveMatch() tira um conjunto de backups de ronda da pasta ao vivo
// (game/csgo) e move-os para uma sub-pasta própria aqui dentro, uma por
// partida arquivada. Nada aqui é apagado sozinho - só o utilizador apaga,
// via deleteArchive(). Ver roundBackups.pruneOldMatches/clearAll para quem
// chama isto.
const fs = require('fs');
const path = require('path');
const paths = require('../config/paths');
const { readRoundInfo } = require('./roundBackupFile');

const ID_PATTERN = /^[A-Za-z0-9_-]+$/;

function safeSegment(value, fallback) {
  const cleaned = String(value || '').replace(/[^A-Za-z0-9_-]/g, '');
  return cleaned || fallback;
}

function moveFile(src, dest) {
  try {
    fs.renameSync(src, dest);
  } catch (err) {
    if (err.code !== 'EXDEV') throw err;
    fs.copyFileSync(src, dest); // src/dest em discos diferentes - rename não funciona entre eles
    fs.unlinkSync(src);
  }
}

const DEMO_PATTERN = /\.dem$/i;

// O GOTV (tv_autorecord, ver convarRegistry.js) grava sempre para a mesma
// pasta dos backups de ronda (game/csgo) e fecha o ficheiro da partida
// anterior mal uma nova comece a gravar - por isso, à hora em que uma
// partida é arquivada, a demo dela já devia estar fechada e pronta para
// mover. Não há nenhum link explícito entre um backup de ronda e a demo
// (o motor não escreve isso lado a lado), por isso corresponde-se pela
// hora: aceita qualquer .dem cujo mtime caia perto do intervalo de rondas
// desta partida, e escolhe o mais próximo do FIM (a demo só fecha/atualiza
// o mtime final por volta do fim da partida, não do início).
function findLiveDemoNear(startMs, endMs) {
  let names;
  try {
    names = fs.readdirSync(paths.CS2_CSGO_DIR);
  } catch (_) {
    return null;
  }
  let best = null;
  let bestDiff = Infinity;
  for (const name of names) {
    if (!DEMO_PATTERN.test(name)) continue;
    const filePath = path.join(paths.CS2_CSGO_DIR, name);
    let mtimeMs;
    try { mtimeMs = fs.statSync(filePath).mtimeMs; } catch (_) { continue; }
    if (mtimeMs < startMs - 5 * 60 * 1000 || mtimeMs > endMs + 20 * 60 * 1000) continue;
    const diff = Math.abs(mtimeMs - endMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = name;
    }
  }
  return best;
}

function findArchivedDemo(dir) {
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch (_) {
    return null;
  }
  return names.find((n) => DEMO_PATTERN.test(n)) || null;
}

// Os ficheiros numa pasta arquivada são só os que lá pusemos nós (uma
// partida por pasta), por isso não precisamos de filtrar por um prefixo
// configurável como roundBackups.list() faz para a pasta ao vivo - basta
// aceitar qualquer nome que acabe em dígitos antes da extensão.
function scanArchiveDir(dir) {
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch (_) {
    return [];
  }
  const pattern = /^(.+?)(\d+)\.[A-Za-z0-9]+$/i;
  const entries = [];
  for (const name of names) {
    const match = name.match(pattern);
    if (!match) continue;
    const filePath = path.join(dir, name);
    let mtimeMs = 0;
    try { mtimeMs = fs.statSync(filePath).mtimeMs; } catch (_) { /* ignora */ }
    entries.push({ round: Number(match[2]), file: name, mtimeMs, info: readRoundInfo(filePath) });
  }
  entries.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return entries;
}

// Move os backups dados (objetos {file, mtimeMs, info} - a forma que
// roundBackups.list() devolve) para uma nova sub-pasta de arquivo, nomeada
// pela data/mapa da última ronda (a mais recente = o fim da partida). Não
// faz nada se vier uma lista vazia. Devolve o id da pasta criada (ou null).
function archiveMatch(backups) {
  if (!backups || !backups.length) return null;

  const byTimeAsc = [...backups].sort((a, b) => a.mtimeMs - b.mtimeMs);
  const last = byTimeAsc[byTimeAsc.length - 1];
  const stamp = new Date(last.mtimeMs || Date.now()).toISOString().replace(/[:.]/g, '-');
  const map = safeSegment(last.info?.map, 'mapa');
  let id = `${stamp}_${map}`;

  const baseDir = paths.ROUND_HISTORY_ARCHIVE_DIR;
  fs.mkdirSync(baseDir, { recursive: true });
  // Em princípio único (timestamp ao milissegundo), mas por garantia -
  // nunca escrever por cima de uma pasta de arquivo já existente.
  let dest = path.join(baseDir, id);
  let suffix = 2;
  while (fs.existsSync(dest)) {
    id = `${stamp}_${map}-${suffix}`;
    dest = path.join(baseDir, id);
    suffix += 1;
  }

  fs.mkdirSync(dest, { recursive: true });
  for (const b of backups) {
    const src = path.join(paths.CS2_CSGO_DIR, b.file);
    try { moveFile(src, path.join(dest, b.file)); } catch (_) { /* ficheiro pode já não existir */ }
  }

  const demoName = findLiveDemoNear(byTimeAsc[0].mtimeMs, last.mtimeMs);
  if (demoName) {
    try {
      moveFile(path.join(paths.CS2_CSGO_DIR, demoName), path.join(dest, demoName));
    } catch (_) {
      // Pode ainda estar trancada (GOTV a gravar/fechar agora mesmo) - fica
      // na pasta ao vivo, sem link de demo para esta partida; não é crítico.
    }
  }
  return id;
}

// Lista as partidas arquivadas, mais recente primeiro - resume cada uma a
// partir dos próprios ficheiros (mapa, quando começou/acabou, placar final,
// nº de rondas), tal como roundBackups.list() faz para a partida ao vivo.
function listArchives() {
  let dirNames;
  try {
    dirNames = fs.readdirSync(paths.ROUND_HISTORY_ARCHIVE_DIR, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name);
  } catch (_) {
    return [];
  }

  const archives = [];
  for (const id of dirNames) {
    const entries = scanArchiveDir(path.join(paths.ROUND_HISTORY_ARCHIVE_DIR, id));
    if (!entries.length) continue;
    const byTimeAsc = [...entries].sort((a, b) => a.mtimeMs - b.mtimeMs);
    const first = byTimeAsc[0];
    const last = byTimeAsc[byTimeAsc.length - 1];
    archives.push({
      id,
      map: last.info?.map || null,
      startedAt: first.info?.timestamp || null,
      endedAt: last.info?.timestamp || null,
      endedAtMs: last.mtimeMs,
      rounds: entries.length,
      finalScore: last.info?.score || null,
      hasDemo: Boolean(findArchivedDemo(path.join(paths.ROUND_HISTORY_ARCHIVE_DIR, id))),
    });
  }
  archives.sort((a, b) => b.endedAtMs - a.endedAtMs);
  return archives;
}

// Detalhe ronda a ronda de uma partida arquivada (mesma forma que
// roundBackups.list(), sem anotações de reverter - não fazem sentido para
// uma partida já terminada).
function getArchive(id) {
  if (!ID_PATTERN.test(id)) return null;
  const dir = path.join(paths.ROUND_HISTORY_ARCHIVE_DIR, id);
  if (!fs.existsSync(dir)) return null;
  return scanArchiveDir(dir);
}

// Só o utilizador chama isto (botão "Apagar" na UI) - nunca automático.
// options.keepDemo: apaga só os backups de ronda e deixa a demo (e a pasta)
// para trás - a partida deixa de aparecer em "Partidas anteriores" (precisa
// de ficheiros de ronda para scanArchiveDir a reconhecer), mas a demo não se
// perde, fica lá para quem for buscá-la à pasta diretamente.
function deleteArchive(id, options = {}) {
  if (!ID_PATTERN.test(id)) throw new Error('id de arquivo inválido');
  const dir = path.join(paths.ROUND_HISTORY_ARCHIVE_DIR, id);
  if (!fs.existsSync(dir)) return null;

  if (options.keepDemo && findArchivedDemo(dir)) {
    let names;
    try { names = fs.readdirSync(dir); } catch (_) { names = []; }
    for (const name of names) {
      if (DEMO_PATTERN.test(name)) continue;
      try { fs.unlinkSync(path.join(dir, name)); } catch (_) { /* ignora */ }
    }
    return { deleted: true, demoKept: true };
  }

  fs.rmSync(dir, { recursive: true, force: true });
  return { deleted: true, demoKept: false };
}

// Copia (nunca move - a pasta de arquivo fica sempre intacta) um backup de
// ronda de uma partida arquivada de volta para a pasta ao vivo (game/csgo),
// para o motor conseguir encontrá-lo por nome com mp_backup_restore_load_file
// (ver routes/match.js POST /round-archives/:id/restore). Sobrepõe de
// propósito um ficheiro ao vivo com o mesmo nome se já existir - os números
// de ronda são por partida, por isso uma partida arquivada e a partida atual
// podem ter, por exemplo, as duas um "round01"; continuar a partir de uma
// ronda arquivada já significa pôr de lado o que a partida atual tinha a
// seguir, tal como acontece ao reverter rondas (ver annotateReverts).
function restoreRoundToLive(id, file) {
  if (!ID_PATTERN.test(id)) throw new Error('id de arquivo inválido');
  const src = path.join(paths.ROUND_HISTORY_ARCHIVE_DIR, id, file);
  if (!fs.existsSync(src)) return null;
  const info = readRoundInfo(src);
  const dest = path.join(paths.CS2_CSGO_DIR, file);
  fs.copyFileSync(src, dest);
  return { file, info };
}

// Caminho absoluto da demo guardada para esta partida arquivada, ou null se
// não houver nenhuma (nunca foi gravada, ou ainda está presa na pasta ao
// vivo por ter estado trancada no momento do arquivo) - ver routes/match.js
// GET /round-archives/:id/demo.
function getArchiveDemoPath(id) {
  if (!ID_PATTERN.test(id)) return null;
  const dir = path.join(paths.ROUND_HISTORY_ARCHIVE_DIR, id);
  const demoName = findArchivedDemo(dir);
  return demoName ? path.join(dir, demoName) : null;
}

module.exports = {
  archiveMatch,
  listArchives,
  getArchive,
  deleteArchive,
  restoreRoundToLive,
  getArchiveDemoPath,
};
