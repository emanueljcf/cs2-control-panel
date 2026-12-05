const express = require('express');
const fs = require('fs');
const path = require('path');
const paths = require('../config/paths');

const router = express.Router();

// Sem login - a app precisa de verificar/descarregar isto ANTES de o
// utilizador conseguir lá entrar com a password do painel. Nada aqui é
// sensível (é só a versão da app e o próprio instalador).
router.get('/api/app/version', (req, res) => {
  try {
    const info = JSON.parse(fs.readFileSync(paths.MOBILE_APP_VERSION_JSON, 'utf8'));
    const hasApk = fs.existsSync(paths.MOBILE_APK_FILE);
    res.json({ ...info, apkAvailable: hasApk, apkUrl: hasApk ? '/api/app/download/app.apk' : null });
  } catch (err) {
    res.status(404).json({ error: 'Versão da app ainda não definida.' });
  }
});

router.get('/api/app/download/app.apk', (req, res) => {
  if (!fs.existsSync(paths.MOBILE_APK_FILE)) {
    return res.status(404).send('App ainda não foi gerada neste servidor.');
  }
  res.download(paths.MOBILE_APK_FILE, 'CS2-Panel.apk');
});

// Digital Asset Links - prova ao Chrome do telemóvel que esta app Android é
// "dona" deste domínio, para a TWA abrir em ecrã cheio (sem barra de
// endereço). express.static ignora pastas com "." no nome (dotfiles), por
// isso esta rota explícita em vez de pôr o ficheiro em public/.well-known/.
router.get('/.well-known/assetlinks.json', (req, res) => {
  res.json([
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: {
        namespace: 'android_app',
        package_name: 'com.cartel90.cs2panel',
        sha256_cert_fingerprints: [
          '78:8D:0B:CF:19:19:8E:09:DC:3D:1A:8B:0E:6E:2E:CD:35:2E:1A:AA:AF:04:18:D1:C3:88:37:39:4C:BB:A2:11',
        ],
      },
    },
  ]);
});

module.exports = router;
