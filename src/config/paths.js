const path = require('path');
const fs = require('fs');
require('dotenv').config({ path: path.join(__dirname, '..', '..', envFile()) });

function envFile() {
  return currentEnv() === 'production' ? '.env.production' : '.env.development';
}

function currentEnv() {
  return process.env.NODE_ENV || 'development';
}

const PROJECT_ROOT = path.join(__dirname, '..', '..');
const CS2_ROOT = process.env.CS2_ROOT;
const CS2_GAME_PORT = Number(process.env.CS2_GAME_PORT || 27015);
const PANEL_PORT = Number(process.env.PANEL_PORT || 3000);

if (!CS2_ROOT) {
  throw new Error('CS2_ROOT não definido. Confirma que .env.development ou .env.production existe e tem CS2_ROOT.');
}

// Localiza o steamcmd.exe: respeita STEAMCMD_PATH se definido, senão tenta o
// layout da release (tools/steamcmd.exe ao lado da pasta "app") e por fim o
// layout usado durante o desenvolvimento desta sessão.
function resolveSteamCmdPath() {
  const candidates = [
    process.env.STEAMCMD_PATH,
    path.join(PROJECT_ROOT, '..', 'tools', 'steamcmd.exe'),
    'C:\\SteamCMD\\steamcmd.exe',
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || candidates[candidates.length - 1];
}

module.exports = {
  PROJECT_ROOT,
  CS2_ROOT,
  CS2_GAME_PORT,
  PANEL_PORT,
  CS2_EXE: path.join(CS2_ROOT, 'game', 'bin', 'win64', 'cs2.exe'),
  CS2_BIN_DIR: path.join(CS2_ROOT, 'game', 'bin', 'win64'),
  CS2_CFG_DIR: path.join(CS2_ROOT, 'game', 'csgo', 'cfg'),
  CS2_MAPCYCLE_FILE: path.join(CS2_ROOT, 'game', 'csgo', 'mapcycle.txt'),
  CS2_CSGO_DIR: path.join(CS2_ROOT, 'game', 'csgo'),
  CS2_ADDONS_DIR: path.join(CS2_ROOT, 'game', 'csgo', 'addons'),
  CS2_GAMEINFO_GI: path.join(CS2_ROOT, 'game', 'csgo', 'gameinfo.gi'),
  // Cópia local (fora do git, ver .gitignore) do MetaMod/CounterStrikeSharp/
  // MatchZy já validados nesta sessão (arrancam sem crash em cs2server-test)
  // - fonte usada por src/core/mods.js para instalar/reinstalar sem depender
  // de internet nem do GitHub CLI em cada vez.
  MODS_CACHE_DIR: path.join(PROJECT_ROOT, 'mods-cache'),
  CS2_BANNED_USER_CFG: path.join(CS2_ROOT, 'game', 'csgo', 'banned_user.cfg'),
  CS2_BANNED_IP_CFG: path.join(CS2_ROOT, 'game', 'csgo', 'banned_ip.cfg'),
  BANS_LOG_JSON: path.join(PROJECT_ROOT, 'state', `bans.${currentEnv()}.json`),
  ROUND_REVERTS_JSON: path.join(PROJECT_ROOT, 'state', `round-reverts.${currentEnv()}.json`),
  MATCHZY_SETTINGS_JSON: path.join(PROJECT_ROOT, 'state', `matchzy-settings.${currentEnv()}.json`),
  // MatchZy exec a config.cfg (sobrescrita a cada atualização do plugin) e
  // DEPOIS o config_override.cfg (nunca tocado por updates) - é aqui que o
  // painel escreve, para as escolhas do admin sobreviverem a um "Atualizar
  // mods" e a um restart (ver src/core/matchzySettings.js).
  CS2_MATCHZY_CFG_OVERRIDE: path.join(CS2_ROOT, 'game', 'csgo', 'cfg', 'MatchZy', 'config_override.cfg'),
  // Onde o MatchZy grava as demos quando está em "Modo de partida"
  // (matchzy_demo_path, default "MatchZy/" - não editado por este painel,
  // por isso assume-se o default). Nada a ver com game/csgo/cfg/MatchZy
  // acima (esse é config/config_override.cfg).
  CS2_MATCHZY_DEMO_DIR: path.join(CS2_ROOT, 'game', 'csgo', 'MatchZy'),
  TEMPLATES_DIR: path.join(PROJECT_ROOT, 'config', 'templates'),
  GAMEMODES_DIR: path.join(PROJECT_ROOT, 'config', 'gamemodes'),
  PRESETS_JSON: path.join(PROJECT_ROOT, 'config', 'presets.json'),
  // Por ambiente: cada deployment (teste vs producao) tem o seu proprio
  // estado operacional (porta, mapa/modo ativo, pid). As regras de jogo em
  // GAMEMODES_DIR ficam partilhadas de propósito, para o que é validado em
  // teste ser exatamente o que se promove para producao.
  SERVER_JSON: path.join(PROJECT_ROOT, 'config', `server.${currentEnv()}.json`),
  AUTH_JSON: path.join(PROJECT_ROOT, 'config', 'auth.json'),
  RUNTIME_JSON: path.join(PROJECT_ROOT, 'state', `runtime.${currentEnv()}.json`),
  BACKUPS_DIR: path.join(PROJECT_ROOT, 'backups', 'cfg-snapshots'),
  // Por ambiente, tal como RUNTIME_JSON/SERVER_JSON - dev e produção são
  // servidores CS2 diferentes, as partidas arquivadas de um não fazem
  // sentido misturadas com as do outro.
  ROUND_HISTORY_ARCHIVE_DIR: path.join(PROJECT_ROOT, 'backups', 'round-history-archive', currentEnv()),
  STEAMCMD_EXE: resolveSteamCmdPath(),
  APPMANIFEST_730: path.join(CS2_ROOT, 'steamapps', 'appmanifest_730.acf'),
  // App Android (TWA/Bubblewrap) que embrulha este painel - ver
  // src/routes/mobileApp.js. O .apk em si não vai para o git (é um binário
  // gerado), só o ficheiro de versão fica versionado.
  MOBILE_APP_DIR: path.join(PROJECT_ROOT, 'mobile-app'),
  MOBILE_APK_FILE: path.join(PROJECT_ROOT, 'mobile-app', 'dist', 'cs2-panel.apk'),
  MOBILE_APP_VERSION_JSON: path.join(PROJECT_ROOT, 'mobile-app', 'shell-version.json'),
};
