const express = require('express');
const settingsStore = require('../core/settingsStore');
const registry = require('../core/convarRegistry');
const rcon = require('../core/rcon');
const processManager = require('../core/processManager');

// O motor nem sempre reexecuta o gamemode_X.cfg (com o mp_backup_round_file
// certo para esse modo - ver cfgGenerator.generateMode) ao trocar de modo
// sem trocar de mapa (confirmado nesta sessão: ficou vazio ao vivo depois
// de mudar de deathmatch para competitivo no mesmo mapa). Por isso aplica-se
// sempre este convar explicitamente a seguir à troca, em vez de confiar só
// no changelevel para o repor.
async function applyBackupRoundFileForMode(mode, server) {
  if (mode === 'deathmatch') {
    return rcon.setConvar('mp_backup_round_file', '""');
  }
  const configured = server.houseRules?.mp_backup_round_file ?? registry.get('mp_backup_round_file').default;
  return rcon.setConvar('mp_backup_round_file', configured ? `"${configured}"` : '""');
}

const router = express.Router();

router.get('/', (req, res) => {
  const modes = settingsStore.GAME_TYPE_MODE;
  const server = settingsStore.getServer();
  res.json({ modes, activeMode: server.activeMode, activePresetId: server.activePresetId });
});

// Ao vivo por omissão: tenta RCON primeiro, só cai para aviso de restart se
// o RCON estiver indisponível ou a tentativa falhar.
router.post('/change', async (req, res) => {
  const { mode } = req.body || {};
  if (!settingsStore.GAME_TYPE_MODE[mode]) return res.status(400).json({ error: 'mode-invalido' });

  const server = settingsStore.getServer();
  const status = processManager.isRunning();
  const { gameType, gameMode } = settingsStore.GAME_TYPE_MODE[mode];

  if (status.running && rcon.isConfigured()) {
    try {
      await rcon.changeMode(gameType, gameMode, server.activeMap);
      await applyBackupRoundFileForMode(mode, server);
      server.activeMode = mode;
      server.activePresetId = null;
      settingsStore.setServer(server);
      return res.json({ applied: true, live: true });
    } catch (err) {
      server.activeMode = mode;
      server.activePresetId = null;
      settingsStore.setServer(server);
      return res.json({ applied: false, pendingRestart: true, warning: `Troca ao vivo falhou (${err.message}) — fica pendente para o próximo restart.` });
    }
  }

  server.activeMode = mode;
  server.activePresetId = null;
  settingsStore.setServer(server);
  res.json({ applied: false, pendingRestart: true, warning: 'Servidor parado ou RCON não configurado — a troca de modo só acontece no próximo arranque.' });
});

module.exports = router;
