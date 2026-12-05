const express = require('express');
const mods = require('../core/mods');
const rcon = require('../core/rcon');
const processManager = require('../core/processManager');
const matchzyRegistry = require('../core/matchzyRegistry');
const matchzySettings = require('../core/matchzySettings');
const matchzyMatch = require('../core/matchzyMatch');
const modsUpdate = require('../core/modsUpdate');

const router = express.Router();

router.get('/status', async (req, res) => {
  res.json(await mods.getStatus());
});

// [só ficheiros em disco, nunca toca no cs2.exe - seguro com jogadores
// ligados] Copia/atualiza MetaMod+CounterStrikeSharp+MatchZy e garante a
// linha no gameinfo.gi. Só fica ativo de verdade no próximo arranque - ver
// POST /restart-to-activate.
router.post('/install', (req, res) => {
  try {
    const result = mods.install();
    // Garante que config_override.cfg existe já com os defaults (ou com o
    // que o admin já tiver escolhido) - nunca sobrescrito por updates do
    // MatchZy, ver matchzySettings.
    matchzySettings.writeConfigOverride(matchzySettings.getSettings());
    res.json({ applied: true, ...result });
  } catch (err) {
    res.status(500).json({ applied: false, error: err.message });
  }
});

// Afinações do MatchZy (ver matchzyRegistry) - persistem em disco e
// aplicam-se ao vivo se o plugin já estiver carregado.
router.get('/matchzy/settings', (req, res) => {
  res.json({ fields: matchzyRegistry.MATCHZY_CONVARS, values: matchzySettings.getSettings() });
});

router.put('/matchzy/settings', async (req, res) => {
  try {
    const result = await matchzySettings.applyChanges(req.body?.changes || {});
    res.json({ applied: true, ...result });
  } catch (err) {
    res.status(500).json({ applied: false, error: err.message });
  }
});

// Só para ver - rondas/demos que o MatchZy gravou com o nome dele enquanto
// geria a partida sozinho (Modo de partida). Nunca há "reverter" aqui, ver
// nota em core/matchzyMatch.js.
router.get('/matchzy/current-match', (req, res) => {
  res.json(matchzyMatch.getReport());
});

router.get('/matchzy/demo/:file', (req, res) => {
  const demoPath = matchzyMatch.getDemoPath(req.params.file);
  if (!demoPath) return res.status(404).json({ error: 'Essa demo já não existe.' });
  res.download(demoPath);
});

// Só consulta o GitHub (releases) - nunca descarrega nada.
router.get('/update/check', async (req, res) => {
  try {
    res.json(await modsUpdate.checkForUpdates());
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

// [destrutivo nos ficheiros - nunca no processo cs2.exe em si] Descarrega a
// última versão de cada mod do GitHub e substitui a cache local + os
// ficheiros instalados. Corre em segundo plano - ver GET /update/status.
router.post('/update/run', (req, res) => {
  if (modsUpdate.getUpdateState().running) {
    return res.status(409).json({ error: 'ja-em-curso' });
  }
  modsUpdate.runUpdate();
  res.json({ started: true });
});

router.get('/update/status', (req, res) => {
  res.json(modsUpdate.getUpdateState());
});

// Ao vivo, sem reiniciar nada: (des)liga só o plugin MatchZy. Exige que o
// MetaMod/CSS já estejam ativos nesta sessão do cs2.exe.
router.post('/matchzy/enable', async (req, res) => {
  const status = await mods.getStatus();
  if (!status.metaActive) {
    return res.status(409).json({
      applied: false,
      error: 'MetaMod/CounterStrikeSharp ainda não estão ativos nesta sessão do servidor - é preciso reiniciar uma vez (só quando não houver jogadores) para ativar. Ver botão "Reiniciar para ativar".',
    });
  }
  try {
    await mods.enableMatchzy();
    res.json({ applied: true, live: true });
  } catch (err) {
    res.status(502).json({ applied: false, error: err.message });
  }
});

router.post('/matchzy/disable', async (req, res) => {
  const status = await mods.getStatus();
  if (!status.metaActive) {
    return res.json({ applied: true, live: true, note: 'Já estava inativo (MetaMod/CSS nem chegaram a arrancar nesta sessão).' });
  }
  try {
    await mods.disableMatchzy();
    res.json({ applied: true, live: true });
  } catch (err) {
    res.status(502).json({ applied: false, error: err.message });
  }
});

// [reinicia o cs2.exe - o único passo desta funcionalidade que não é ao
// vivo] Só necessário UMA VEZ, para o MetaMod entrar em ação pela primeira
// vez numa instalação que ainda não tinha isto a correr (o motor só lê o
// gameinfo.gi no arranque). A pedido explícito do utilizador, NÃO bloqueia
// com jogadores ligados - o aviso fica só no popup de confirmação da UI (ver
// public/js/app.js); aqui só se regista quantos foram desconectados, para
// aparecer na resposta.
router.post('/restart-to-activate', async (req, res) => {
  const status = processManager.isRunning();
  if (!status.running) {
    return res.status(409).json({ applied: false, error: 'O servidor não está a correr.' });
  }
  let disconnectedHumans = 0;
  if (rcon.isConfigured()) {
    try {
      const players = await rcon.getPlayers();
      disconnectedHumans = players.filter((p) => !p.isBot).length;
    } catch (_) { /* segue mesmo sem saber - não bloqueia */ }
  }

  try {
    await processManager.stop();
    // Só agora, com o processo parado, o gameinfo.gi deixa de estar
    // trancado (ver mods.addHook) - garante a linha antes de arrancar de
    // novo, mesmo que install() tenha corrido antes com o servidor ligado.
    mods.install();
    await processManager.start();
    res.json({ applied: true, restarted: true, disconnectedHumans });
  } catch (err) {
    res.status(502).json({ applied: false, error: err.message });
  }
});

module.exports = router;
