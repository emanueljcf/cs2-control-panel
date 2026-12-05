// Instalação/estado do MetaMod:Source + CounterStrikeSharp + MatchZy -
// ver docs/RELEASE_PACKAGING.md para o histórico (build 1491 dava access
// violation; 1494 + ordem correta no gameinfo.gi funciona, confirmado em
// cs2server-test nesta sessão).
//
// Dois estados bem distintos, NUNCA confundir:
//   - "instalado em disco" (ficheiros + linha no gameinfo.gi): o motor só lê
//     isto no ARRANQUE - instalar/copiar ficheiros com o servidor a correr
//     não muda nada na sessão atual, só na próxima vez que o cs2.exe
//     arrancar (ver install()).
//   - "ativo nesta sessão": se o cs2.exe atual já arrancou depois de
//     instalado, "meta version" responde e os comandos css_plugins existem.
//     Com isto ativo, carregar/descarregar o MatchZy em si (enable/disable)
//     É ao vivo, via RCON, sem reiniciar nada - "meta"+"css" ficam sempre lá,
//     só o PLUGIN MatchZy entra e sai.
const fs = require('fs');
const path = require('path');
const paths = require('../config/paths');
const rcon = require('../core/rcon');

const HOOK_LINE = '\t\t\tGame\tcsgo/addons/metamod';

// Tolerante a ficheiros trancados (ex. uma DLL do MetaMod/CSS que o cs2.exe
// já tem carregada em memória - confirmado nesta sessão que isso acontece
// com o gameinfo.gi, pode acontecer também com estas DLLs ao atualizar com
// o servidor a correr): em vez de abortar tudo, salta esse ficheiro e
// continua, devolvendo a lista do que ficou por copiar. Útil para
// modsUpdate.js saber que um restart vai ser preciso para terminar.
function copyDirRecursive(src, dest, skipped = []) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDirRecursive(s, d, skipped);
    } else {
      try {
        fs.copyFileSync(s, d);
      } catch (err) {
        if (err.code === 'EBUSY' || err.code === 'EPERM') skipped.push(d);
        else throw err;
      }
    }
  }
  return skipped;
}

// A ordem em SearchPaths importa (o motor usa o primeiro "Game" que tiver o
// ficheiro pedido): a linha do MetaMod tem de vir ANTES de "Game csgo", ou
// o override nunca é encontrado (confirmado nesta sessão - é essa, e não a
// versão, a causa real do crash anterior). Idempotente: não duplica a linha
// se já estiver lá.
// Nunca usar ^/$ com /m sobre o texto todo para isto: no JS, ^/$ em modo
// multiline tratam um \r SOLTO (sem \n a seguir) como terminador de linha
// na mesma, e já aconteceu em produção o ficheiro ficar com a linha do
// hook colada à linha anterior por um \r sem \n (uma troca de linha a
// menos) - a essa versão corrompida "parecia" estar instalada e no sítio
// certo para estes dois testes, e por isso nunca mais era corrigida, e o
// MetaMod nunca carregava de verdade. Por isso: dividir só por quebras de
// linha REAIS (\r\n ou \n), nunca \r sozinho - um \r sem \n a seguir fica
// parte do conteúdo da linha, não conta como separador.
function splitRealLines(text) {
  return text.split(/\r\n|\n/);
}

function isHookInstalled() {
  if (!fs.existsSync(paths.CS2_GAMEINFO_GI)) return false;
  const text = fs.readFileSync(paths.CS2_GAMEINFO_GI, 'utf8');
  return splitRealLines(text).some((line) => line.trim() === 'Game\tcsgo/addons/metamod');
}

// Devolve true se a linha ficou lá (ou já lá estava), false se o ficheiro
// está trancado agora mesmo (o cs2.exe a correr mantém o gameinfo.gi aberto
// - confirmado nesta sessão ao tentar instalar em produção com o servidor
// ligado) - nesse caso fica pendente para quando o processo for reiniciado
// (ver routes/mods.js POST /restart-to-activate, que chama isto logo depois
// do stop() e antes do start(), já destrancado).
function addHook() {
  const raw = fs.readFileSync(paths.CS2_GAMEINFO_GI, 'utf8');
  if (isHookInstalled()) return true; // já está lá, e na sua própria linha

  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const lines = splitRealLines(raw);

  // Pode haver um resto de uma instalação anterior corrompida (a linha
  // fundida com outra, ver nota em splitRealLines) - tira qualquer
  // ocorrência solta do texto do hook antes de inserir de novo, senão
  // ficavam duas.
  for (let i = 0; i < lines.length; i++) {
    lines[i] = lines[i].replace(/[ \t]*Game[ \t]+csgo\/addons\/metamod/g, '');
  }

  const targetIdx = lines.findIndex((line) => line.trim() === 'Game\tcsgo');
  if (targetIdx === -1) {
    throw new Error('Não encontrei a linha "Game csgo" no gameinfo.gi - estrutura inesperada, não editado por segurança.');
  }
  lines.splice(targetIdx, 0, HOOK_LINE);
  const updated = lines.join(eol);
  try {
    fs.writeFileSync(paths.CS2_GAMEINFO_GI, updated, 'utf8');
    return true;
  } catch (err) {
    if (err.code === 'EBUSY' || err.code === 'EPERM') return false;
    throw err;
  }
}

// Ficheiros instalados nesta instalação (metamod/addons + css/addons já lá
// estão) - não confirma a ordem do gameinfo.gi, só que os ficheiros existem.
function filesInstalled() {
  return fs.existsSync(path.join(paths.CS2_ADDONS_DIR, 'metamod'))
    && fs.existsSync(path.join(paths.CS2_ADDONS_DIR, 'counterstrikesharp'))
    && fs.existsSync(path.join(paths.CS2_ADDONS_DIR, 'counterstrikesharp', 'plugins', 'MatchZy'));
}

// [só ficheiros em disco - nunca toca no processo cs2.exe, seguro a qualquer
// hora, mesmo com jogadores ligados] Copia MetaMod + CounterStrikeSharp +
// MatchZy da cache local (mods-cache/, ver VERSIONS.txt lá dentro para as
// versões exatas validadas) para esta instalação. A linha do gameinfo.gi só
// consegue ser escrita se o cs2.exe não a tiver aberta agora (confirmado
// nesta sessão - fica "hookInstalled: false, hookPendingRestart: true" nesse
// caso, até ao próximo restart - ver routes/mods.js POST /restart-to-activate).
function install() {
  const cache = paths.MODS_CACHE_DIR;
  const skipped = [];
  copyDirRecursive(path.join(cache, 'metamod', 'addons'), paths.CS2_ADDONS_DIR, skipped);
  copyDirRecursive(path.join(cache, 'counterstrikesharp', 'addons'), paths.CS2_ADDONS_DIR, skipped);
  copyDirRecursive(path.join(cache, 'matchzy', 'addons'), paths.CS2_ADDONS_DIR, skipped);
  copyDirRecursive(path.join(cache, 'matchzy', 'cfg'), paths.CS2_CFG_DIR, skipped);
  const hookWritten = addHook();
  return {
    filesInstalled: filesInstalled(),
    hookInstalled: isHookInstalled(),
    hookPendingRestart: !hookWritten,
    skippedFiles: skipped,
  };
}

// "css_plugins unload"/"load" trabalham por ÍNDICE (o nº "#N" da listagem),
// nunca pelo nome - confirmado nesta sessão: um "load matchzy" com o
// MatchZy já carregado (auto-carregado pelo CounterStrikeSharp a partir da
// pasta plugins/ em todos os arranques) cria uma SEGUNDA instância em vez de
// avisar que já estava, e "unload matchzy" (nome) não encontra nada para
// descarregar - só "unload <indice>" funciona. Por isso procura-se sempre
// os índices atuais antes de agir, nunca se chama load/unload pelo nome.
// Nota também: "UNLOADED" contém a substring "LOADED" - nunca testar só por
// essa palavra, tem de ser a linha completa "[#N:LOADED]".
const MATCHZY_LOADED_LINE = /\[#(\d+):LOADED\]:\s*"MatchZy"/gi;

async function matchzyLoadedIndexes() {
  let list;
  try {
    list = await rcon.command('css_plugins list');
  } catch (_) {
    return [];
  }
  const indexes = [];
  let m;
  MATCHZY_LOADED_LINE.lastIndex = 0;
  while ((m = MATCHZY_LOADED_LINE.exec(list))) indexes.push(Number(m[1]));
  return indexes;
}

// Ao vivo: consulta se o MetaMod/CounterStrikeSharp já estão a correr NESTA
// sessão do cs2.exe (não confundir com filesInstalled/isHookInstalled, que
// são só o estado em disco). "meta version" só responde se o motor os tiver
// mesmo carregado no arranque atual.
async function liveStatus() {
  let metaActive = false;
  let matchzyLoaded = false;
  try {
    const raw = await rcon.command('meta version');
    metaActive = /Metamod:Source version/i.test(raw);
  } catch (_) {
    metaActive = false;
  }
  if (metaActive) {
    matchzyLoaded = (await matchzyLoadedIndexes()).length > 0;
  }
  return { metaActive, matchzyLoaded };
}

async function getStatus() {
  const live = await liveStatus();
  const filesOk = filesInstalled();
  return {
    filesInstalled: filesOk,
    hookInstalled: isHookInstalled(),
    metaActive: live.metaActive,
    matchzyLoaded: live.matchzyLoaded,
    // Reiniciar resolveria algo: ficheiros já lá (install() escreve a linha
    // do gameinfo.gi no momento certo, mesmo que ainda não esteja escrita
    // agora por o processo a ter aberta) mas a sessão atual ainda não tem
    // isto a correr.
    needsRestartToActivate: filesOk && !live.metaActive,
  };
}

// Ao vivo, sem reiniciar nada: carrega/descarrega só o plugin MatchZy. Exige
// que o MetaMod/CSS já estejam ativos nesta sessão (ver liveStatus) - sem
// isso não há "css_plugins" nenhum para falar com.
// matchzy_autostart_mode 0 (nem match mode nem practice mode) a seguir ao
// load: por defeito o MatchZy arrancaria em "match mode" (1), que assume
// controlo do fluxo da partida (ready-up, veto, etc.) - como isto é só para
// ligar o plugin e ter os comandos dele disponíveis, sem mudar o que já
// temos a correr, deixa-se adormecido até ser preciso configurar isso à
// parte.
async function enableMatchzy() {
  const already = await matchzyLoadedIndexes();
  if (already.length === 0) {
    await rcon.command('css_plugins load matchzy');
  }
  return rcon.command('matchzy_autostart_mode 0');
}

// Descarrega TODAS as instâncias atualmente carregadas (nunca deveria haver
// mais do que uma, mas por garantia - ver nota em matchzyLoadedIndexes).
async function disableMatchzy() {
  const loaded = await matchzyLoadedIndexes();
  for (const idx of loaded) {
    await rcon.command(`css_plugins unload ${idx}`);
  }
  return loaded.length;
}

module.exports = {
  install,
  filesInstalled,
  isHookInstalled,
  liveStatus,
  getStatus,
  enableMatchzy,
  disableMatchzy,
};
