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
function deleteArchive(id) {
  if (!ID_PATTERN.test(id)) throw new Error('id de arquivo inválido');
  const dir = path.join(paths.ROUND_HISTORY_ARCHIVE_DIR, id);
  if (!fs.existsSync(dir)) return false;
  fs.rmSync(dir, { recursive: true, force: true });
  return true;
}

module.exports = { archiveMatch, listArchives, getArchive, deleteArchive };
