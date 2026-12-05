// Gera o projeto Android (TWA) e a keystore de assinatura de forma
// não-interativa, sem passar por nenhum wizard de prompts - os valores vêm
// todos daqui, controlados por nós, em vez de simulares respostas a perguntas
// (algumas das quais são consentimentos que só o próprio utilizador pode dar).
const path = require('path');
const os = require('os');
const fs = require('fs');
const core = require('@bubblewrap/core');
const creds = require('./keystore-credentials.json');

const TARGET_DIR = __dirname;
const MANIFEST_URL = 'https://desktop-dqkk04i.tail9c9827.ts.net/manifest.json';

async function main() {
  const twaManifest = await core.TwaManifest.fromWebManifest(MANIFEST_URL);

  twaManifest.packageId = 'com.cartel90.cs2panel';
  twaManifest.launcherName = 'CS2 Panel';
  twaManifest.appVersionCode = 1;
  twaManifest.appVersionName = '1.0.0';
  // Query string lida por public/js/app-update.js para saber que versão da
  // app (shell) está instalada e comparar com /api/app/version.
  twaManifest.startUrl = '/?shell=1.0.0';
  twaManifest.signingKey.path = path.join(TARGET_DIR, creds.keystorePath);
  twaManifest.signingKey.alias = creds.alias;

  await twaManifest.saveToFile(path.join(TARGET_DIR, 'twa-manifest.json'));

  const log = new core.ConsoleLog('gerar-twa');
  const twaGenerator = new core.TwaGenerator();
  console.log('A gerar o projeto Android...');
  await twaGenerator.createTwaProject(TARGET_DIR, twaManifest, log, (current, total) => {
    if (current === total) console.log('Projeto Android gerado.');
  });

  const manifestContents = await fs.promises.readFile(path.join(TARGET_DIR, 'twa-manifest.json'));
  const sum = require('crypto').createHash('sha1').update(manifestContents).digest('hex');
  await fs.promises.writeFile(path.join(TARGET_DIR, 'manifest-checksum.txt'), sum);

  if (!fs.existsSync(twaManifest.signingKey.path)) {
    console.log('A gerar a keystore de assinatura...');
    const config = await core.Config.loadConfig(path.join(os.homedir(), '.bubblewrap', 'config.json'));
    const jdkHelper = new core.JdkHelper(process, config);
    const keytool = new core.KeyTool(jdkHelper);
    await keytool.createSigningKey({
      fullName: 'CS2 LAN Admin',
      organizationalUnit: 'CS2 Panel',
      organization: 'CS2 LAN',
      country: 'PT',
      password: creds.keystorePassword,
      keypassword: creds.keyPassword,
      alias: twaManifest.signingKey.alias,
      path: twaManifest.signingKey.path,
    });
    console.log('Keystore criada em', twaManifest.signingKey.path);
  } else {
    console.log('Keystore já existia, não foi recriada:', twaManifest.signingKey.path);
  }

  console.log('OK - pronto para "npx bubblewrap build"');
}

main().catch((err) => {
  console.error('ERRO:', err);
  process.exit(1);
});
