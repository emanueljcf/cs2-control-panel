# App Android do painel (TWA)

Não é uma app "real" separada — é o `public/` do painel embrulhado numa app
Android (Trusted Web Activity), que abre sempre a página ao vivo em
`https://desktop-dqkk04i.tail9c9827.ts.net/`. Por isso **o conteúdo
(funcionalidades, UI) atualiza-se sozinho**, sem reinstalar nada - só a
"casca" nativa (ícone, nome, splash) é que precisa de um novo `.apk`.

## Ferramentas instaladas nesta máquina

- JDK 17 (Temurin): `C:\Program Files\Eclipse Adoptium\jdk-17.0.21.10002-hotspot`
- Android SDK: `C:\android-sdk\cmdline-tools\latest` (tem de ser um caminho
  **sem espaços** - o bubblewrap/AGP no Windows não lida bem com isso)
- Config do bubblewrap: `C:\Users\Cartel 90\.bubblewrap\config.json`

## Como voltar a gerar o `.apk` depois de mudar algo (ícone, nome, etc.)

1. Se mudou o `public/manifest.json`, `generate.js` vai buscá-lo outra vez a
   `https://desktop-dqkk04i.tail9c9827.ts.net/manifest.json` - o painel tem
   de estar a correr e acessível por Tailscale nessa altura.
2. Edita `mobile-app/generate.js` se precisares de mudar `appVersionCode`,
   `appVersionName` ou o `startUrl` (o `?shell=X.Y.Z` tem de bater certo com
   o que pões em `mobile-app/shell-version.json`).
3. `cd mobile-app && node generate.js` (não usa prompts - lê tudo de
   `keystore-credentials.json`)
4. Build + assinatura (ver comandos abaixo) - **não uses `npx bubblewrap
   build`**: no Windows, o Node não consegue invocar `gradlew.bat`
   diretamente (bug conhecido do bubblewrap), por isso fazemos os 3 passos à
   mão.

```sh
# 1. Build (gera app-release-unsigned.apk)
cd mobile-app
JAVA_HOME="C:\Program Files\Eclipse Adoptium\jdk-17.0.21.10002-hotspot" \
ANDROID_HOME="C:\android-sdk\cmdline-tools\latest" \
PATH="/c/Program Files/Eclipse Adoptium/jdk-17.0.21.10002-hotspot/bin:$PATH" \
./gradlew.bat assembleRelease --stacktrace

# 2. Alinhar
SDK="/c/android-sdk/cmdline-tools/latest"; BT="$SDK/build-tools/36.1.0"
"$BT/zipalign.exe" -v -f -p 4 app/build/outputs/apk/release/app-release-unsigned.apk app-release-aligned.apk

# 3. Assinar (ks-pass e key-pass têm de ser O MESMO valor - keystore é
#    PKCS12, não suporta senhas diferentes por chave, mesmo pedindo duas)
JAVA_BIN="/c/Program Files/Eclipse Adoptium/jdk-17.0.21.10002-hotspot/bin"
"$JAVA_BIN/java.exe" -Xmx1024M -Xss1m -jar "$SDK/build-tools/36.1.0/lib/apksigner.jar" sign \
  --ks android.keystore --ks-key-alias cs2panel \
  --ks-pass "pass:<keystorePassword de keystore-credentials.json>" \
  --key-pass "pass:<o MESMO valor>" \
  --out app-release-signed.apk app-release-aligned.apk

# 4. Publicar
mkdir -p dist && cp app-release-signed.apk dist/cs2-panel.apk
rm -f app-release-aligned.apk app-release-signed.apk app-release-signed.apk.idsig
```

5. Edita `mobile-app/shell-version.json` com a nova versão.
6. Reinicia o painel (só o processo Node do painel - **não** o servidor CS2)
   para ele apanhar o `.apk` novo em `/api/app/download/app.apk`.

Os telemóveis já instalados mostram um aviso "Nova versão da app disponível"
(ver `public/js/app-update.js`) e deixam descarregar/instalar com um toque -
o Android pede sempre confirmação manual para instalar por cima (não há
update 100% silencioso fora da Play Store).

## A keystore (`android.keystore`)

**Nunca perder nem regenerar** - é o que assina a app. Se mudar, o Android
trata a próxima versão como uma app diferente (todos teriam de desinstalar a
antiga primeiro). As senhas estão em `keystore-credentials.json` (fora do
git). O fingerprint SHA-256 também está lá - é o mesmo que está em
`/.well-known/assetlinks.json` (ver `src/routes/mobileApp.js`), que é o que
deixa a app abrir em ecrã cheio sem barra de endereço do Chrome.

## Problemas que já apareceram (para não repetir a investigação)

- **Caminhos com espaços** ("Cartel 90", "Program Files") fazem o
  `--sdk_root` do bubblewrap partir-se a meio no Windows - por isso o SDK
  vive em `C:\android-sdk`, fora da pasta do utilizador.
- **Gradle Daemon em cache**: depois de instalar uma plataforma/build-tools
  nova, se o erro continuar a dizer "Failed to find target" mesmo com a
  pasta a existir em disco, corre `./gradlew.bat --stop` antes de tentar de
  novo - o daemon guarda o scan antigo do SDK em memória.
- **`gradlew.bat` "is not recognized"**: é um bug do bubblewrap no Windows
  (o Node não consegue `execFile` um `.bat` sem `shell: true`) - daí
  corrermos o `gradlew.bat` nós próprios em vez de `npx bubblewrap build`.
