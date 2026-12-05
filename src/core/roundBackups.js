// Le os backups de ronda que o proprio motor do CS2 grava em disco (um por
// ronda terminada, ver convar mp_backup_round_file em convarRegistry.js) -
// e a unica fonte real de "reverter rondas": o painel nao tem acesso ao
// estado de jogo (posicoes, dinheiro, equipamento) senao atraves disto.
const fs = require('fs');
const path = require('path');
const paths = require('../config/paths');
const registry = require('./convarRegistry');
const settingsStore = require('./settingsStore');
const revertLog = require('./revertLog');

function getPrefix() {
  const server = settingsStore.getServer();
  // "??" (não "||"): uma string vazia explícita significa que o admin
  // desligou os backups de propósito - não deve cair no default.
  const configured = server.houseRules?.mp_backup_round_file;
  return configured ?? registry.get('mp_backup_round_file').default;
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// --- Parser minimo do formato KeyValues/VDF usado pelos ficheiros de
// backup de ronda (mesmo formato de config do motor Source). So precisamos
// de ler de volta um subconjunto de campos (ver readRoundInfo) - nao
// validamos nem preservamos tudo, so o suficiente para nao rebentar com
// blocos aninhados (Items/MatchStats/WeaponPurchases) que nao nos
// interessam.
function parseKeyValues(text) {
  let i = 0;
  const n = text.length;

  function skipWs() {
    while (i < n) {
      const c = text[i];
      if (c === ' ' || c === '\t' || c === '\r' || c === '\n') { i++; continue; }
      if (c === '/' && text[i + 1] === '/') { while (i < n && text[i] !== '\n') i++; continue; }
      break;
    }
  }

  function readToken() {
    skipWs();
    if (i >= n) return null;
    if (text[i] === '{' || text[i] === '}') return text[i++];
    if (text[i] === '"') {
      i++;
      let out = '';
      while (i < n && text[i] !== '"') {
        if (text[i] === '\\' && i + 1 < n) { out += text[i + 1]; i += 2; continue; }
        out += text[i]; i++;
      }
      i++; // fecha aspas
      return out;
    }
    const start = i;
    while (i < n && !/\s|[{}]/.test(text[i])) i++;
    return text.slice(start, i);
  }

  function assign(obj, key, value) {
    if (Object.prototype.hasOwnProperty.call(obj, key)) {
      if (Array.isArray(obj[key])) obj[key].push(value);
      else obj[key] = [obj[key], value];
    } else {
      obj[key] = value;
    }
  }

  function parseObject() {
    const obj = {};
    while (true) {
      skipWs();
      if (i >= n || text[i] === '}') { i++; break; }
      const key = readToken();
      if (key === null) break;
      skipWs();
      if (text[i] === '{') {
        i++;
        assign(obj, key, parseObject());
      } else {
        assign(obj, key, readToken());
      }
    }
    return obj;
  }

  skipWs();
  const rootKey = readToken();
  skipWs();
  if (rootKey === null || text[i] !== '{') return {};
  i++;
  return { [rootKey]: parseObject() };
}

// Extrai só o que a UI mostra (placar e jogadores) de um backup de ronda -
// nunca deixa um ficheiro malformado/inesperado rebentar a lista inteira.
function readRoundInfo(filePath) {
  try {
    const text = fs.readFileSync(filePath, 'utf8');
    const root = parseKeyValues(text)?.SaveFile;
    if (!root) return null;

    const players = [];
    for (const teamKey of ['PlayersOnTeam1', 'PlayersOnTeam2']) {
      const team = root[teamKey];
      if (!team || typeof team !== 'object') continue;
      for (const steamid of Object.keys(team)) {
        const p = team[steamid];
        if (!p || typeof p !== 'object') continue;
        players.push({
          team: teamKey === 'PlayersOnTeam1' ? 1 : 2,
          name: p.name || steamid,
          kills: Number(p.kills ?? 0),
          deaths: Number(p.deaths ?? 0),
          assists: Number(p.assists ?? 0),
          cash: Number(p.cash ?? 0),
        });
      }
    }

    // O motor guarda o placar por "metade" (FirstHalfScore, SecondHalfScore,
    // e em prolongamento provavelmente mais chaves "...HalfScore") -
    // FirstHalfScore fica CONGELADO no valor do intervalo assim que a 2ª
    // parte começa (confirmado nesta sessão: rondas 13-24 de uma partida
    // real tinham todas o mesmo FirstHalfScore "5-7"). O placar verdadeiro
    // a cada momento é a SOMA de todas as metades já jogadas até aqui, por
    // isso soma-se qualquer chave "*HalfScore" em vez de usar só a primeira.
    const halfScoreKeys = Object.keys(root).filter((k) => /HalfScore$/i.test(k));
    const score = halfScoreKeys.length
      ? halfScoreKeys.reduce((acc, k) => {
        const half = root[k];
        return {
          team1: acc.team1 + Number(half?.team1 ?? 0),
          team2: acc.team2 + Number(half?.team2 ?? 0),
        };
      }, { team1: 0, team2: 0 })
      : null;

    let timestampMs = null;
    if (root.timestamp) {
      const parsed = new Date(root.timestamp.replace(' ', 'T'));
      if (!Number.isNaN(parsed.getTime())) timestampMs = parsed.getTime();
    }

    // Nº de metades já jogadas até este backup (Primeira+Segunda = so
    // tempo regulamentar; a partir da Terceira é prolongamento - ver
    // findOvertimeStart). Confirmado nos binarios do motor (server.dll)
    // que só existem os literais ...Third/FourthHalfScore: o motor nao cria
    // Fifth/Sixth para prolongamentos extra, continua a acumular nestas
    // duas mesmo que haja mais de um prolongamento.
    const halves = halfScoreKeys.length;

    return { timestamp: root.timestamp || null, timestampMs, map: root.map || null, score, halves, players };
  } catch (_) {
    return null;
  }
}

// Não sabemos ao certo o padrão exato de nome gerado pelo motor (pode levar
// o nome do mapa a meio - ver mp_backup_round_file_pattern), por isso
// aceita-se qualquer ficheiro que comece pelo prefixo configurado e cujo
// último grupo de dígitos antes da extensão seja o número da ronda. Esse
// número só serve para apresentação (ver nota abaixo sobre ordenação).
//
// Ordenado por mtime (data de modificação), não pelo número de ronda: o
// motor nunca apaga estes ficheiros sozinho, por isso uma partida/mapa
// anterior pode deixar números de ronda mais altos do que os da partida
// atual. Ordenar por número de ronda faria "a ronda mais recente" apontar
// para outro jogo. mtime reflete sempre a ordem real em que os ficheiros
// foram escritos nesta sessão do servidor.
function list() {
  const prefix = getPrefix();
  if (!prefix) return [];

  let names;
  try {
    names = fs.readdirSync(paths.CS2_CSGO_DIR);
  } catch (_) {
    return [];
  }

  const pattern = new RegExp(`^${escapeRegExp(prefix)}.*?(\\d+)\\.[A-Za-z0-9]+$`, 'i');
  const backups = [];
  for (const name of names) {
    const match = name.match(pattern);
    if (!match) continue;
    const filePath = path.join(paths.CS2_CSGO_DIR, name);
    let mtimeMs = 0;
    try {
      mtimeMs = fs.statSync(filePath).mtimeMs;
    } catch (_) { /* ficheiro pode ter sido removido entre o readdir e o stat */ }
    backups.push({ round: Number(match[1]), file: name, mtimeMs, info: readRoundInfo(filePath) });
  }
  backups.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return backups;
}

// Encontra o backup que marca o fim do tempo regulamentar - a última ronda
// com só 2 metades jogadas (Primeira+Segunda), logo antes de aparecer uma
// com mais (Terceira = já é prolongamento). É o alvo para "reiniciar desde o
// prolongamento": repõe o placar exatamente como estava quando a partida
// empatou, descartando as rondas de prolongamento já jogadas. Devolve null
// se a partida ainda nao chegou a prolongamento (nenhum backup com >2
// metades) - nesse caso nao ha nada para reiniciar.
function findOvertimeStart() {
  const byTimeAsc = [...list()].sort((a, b) => a.mtimeMs - b.mtimeMs);
  let lastPreOvertime = null;
  for (const b of byTimeAsc) {
    const halves = b.info?.halves ?? 0;
    if (halves > 2) break; // a partir daqui é prolongamento - para de procurar
    lastPreOvertime = b;
  }
  const enteredOvertime = byTimeAsc.some((b) => (b.info?.halves ?? 0) > 2);
  return enteredOvertime ? lastPreOvertime : null;
}

// Apaga TODOS os backups de ronda em disco (e o histórico de reversões, que
// deixa de fazer sentido sem os ficheiros a que se refere). Usado quando o
// servidor é desligado - nessa altura não há "próxima ronda" para preservar,
// por isso não há razão para distinguir partida atual de partidas antigas.
function clearAll() {
  if (!settingsStore.getServer().autoClearRoundHistory) return 0;
  const backups = list();
  for (const b of backups) {
    try { fs.unlinkSync(path.join(paths.CS2_CSGO_DIR, b.file)); } catch (_) { /* já não existe */ }
  }
  revertLog.clear();
  return backups.length;
}

// Chamado sempre que aparece um novo backup round00: é o próprio motor a
// confirmar que uma partida nova começou agora mesmo (reinicia a contagem de
// rondas só no início de uma partida - ver nota em list() sobre números de
// ronda poderem repetir-se entre partidas). Qualquer backup escrito ANTES
// desse round00 pertence, por definição, a uma partida já terminada - a
// partir daqui o histórico mostrado na UI só tem rondas desta partida.
// Nunca apaga o round00 mais recente nem nada escrito depois dele, por isso
// nunca arrisca cortar o histórico de reverter rondas de uma partida em curso.
function pruneOldMatches() {
  if (!settingsStore.getServer().autoClearRoundHistory) return 0;
  const backups = list();
  const newestRound0 = backups
    .filter((b) => b.round === 0)
    .sort((a, b) => b.mtimeMs - a.mtimeMs)[0];
  if (!newestRound0) return 0;

  const stale = backups.filter((b) => b.mtimeMs < newestRound0.mtimeMs);
  for (const b of stale) {
    try { fs.unlinkSync(path.join(paths.CS2_CSGO_DIR, b.file)); } catch (_) { /* já não existe */ }
  }
  if (stale.length) revertLog.clear();
  return stale.length;
}

// Anota cada backup com o histórico de reversões do painel (revertLog):
// - revertPoints: esta ronda foi, em algum momento, o destino de um
//   "reverter rondas" (ponto a partir do qual o jogo recomeçou).
// - resultsFromRevert: esta ronda é a primeira a terminar depois de uma
//   reversão - ou seja, é uma ronda "nova" que pode reutilizar um número já
//   usado antes do retrocesso (o motor não soube/quis saltar números).
// Tudo calculado a partir do log, nunca guardado no proprio backup - por
// isso um backup pode ganhar novas anotações mesmo depois de escrito.
function annotateReverts(backups) {
  const events = revertLog.getLog();
  if (!events.length) return backups;

  const byMtimeAsc = [...backups].sort((a, b) => a.mtimeMs - b.mtimeMs);
  const resultFor = new Map(); // file -> evento que lhe deu origem (o mais recente antes dele)
  for (const ev of events) {
    const at = new Date(ev.at).getTime();
    if (Number.isNaN(at)) continue;
    const next = byMtimeAsc.find((b) => b.mtimeMs > at);
    if (!next) continue;
    const current = resultFor.get(next.file);
    if (!current || at > new Date(current.at).getTime()) resultFor.set(next.file, ev);
  }

  return backups.map((b) => {
    const revertPoints = events
      .filter((ev) => ev.toRound === b.round)
      .map((ev) => ({ at: ev.at, revertedRounds: ev.revertedRounds }));
    const resultsFromRevert = resultFor.get(b.file) || null;
    return {
      ...b,
      ...(revertPoints.length ? { revertPoints } : {}),
      ...(resultsFromRevert ? { resultsFromRevert: { at: resultsFromRevert.at, toRound: resultsFromRevert.toRound, revertedRounds: resultsFromRevert.revertedRounds } } : {}),
    };
  });
}

module.exports = { list, getPrefix, annotateReverts, clearAll, pruneOldMatches, findOvertimeStart };
