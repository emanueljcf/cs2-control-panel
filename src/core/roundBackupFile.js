// Leitura pura de um ficheiro de backup de ronda do motor (formato
// KeyValues/VDF) - sem noção de onde o ficheiro está (live em
// game/csgo ou arquivado em backups/round-history-archive), para poder
// ser reusado tanto por roundBackups.js (ficheiros ao vivo) como por
// roundBackupArchive.js (partidas já arquivadas).
const fs = require('fs');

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
    // roundBackups.findOvertimeStart). Confirmado nos binarios do motor
    // (server.dll) que só existem os literais ...Third/FourthHalfScore: o
    // motor nao cria Fifth/Sixth para prolongamentos extra, continua a
    // acumular nestas duas mesmo que haja mais de um prolongamento.
    const halves = halfScoreKeys.length;

    return { timestamp: root.timestamp || null, timestampMs, map: root.map || null, score, halves, players };
  } catch (_) {
    return null;
  }
}

module.exports = { parseKeyValues, readRoundInfo };
