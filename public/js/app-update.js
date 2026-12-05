// Regista o service worker (app shell, ver sw.js) e, só quando a página está
// a correr dentro da app Android (TWA), verifica se há uma versão mais
// recente do instalador (.apk) e mostra um aviso para atualizar.
// A app em si (TWA) carrega sempre a página ao vivo, por isso funcionalidades
// do painel atualizam-se sozinhas; isto é só para quando muda a própria app
// nativa (ícone, nome, etc.) - ver mobile-app/README e src/routes/mobileApp.js.

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

// Fora da app (a abrir o painel num browser normal), oferece o instalador -
// é como quem usa pelo telemóvel a encontra sem precisar de lhe mandarem o
// link à parte.
(function offerApkDownload() {
  const isInsideTwa = document.referrer.startsWith('android-app://');
  if (isInsideTwa) return;
  const link = document.getElementById('login-apk-link');
  if (!link) return;

  fetch('/api/app/version')
    .then((r) => (r.ok ? r.json() : null))
    .then((info) => {
      if (!info || !info.apkAvailable) return;
      link.innerHTML = `<a href="${info.apkUrl}">Descarregar a app Android do painel</a>`;
      link.classList.remove('hidden');
    })
    .catch(() => {});
})();

(function checkAppShellUpdate() {
  const isInsideTwa = document.referrer.startsWith('android-app://');
  if (!isInsideTwa) return;

  const installedShellVersion = new URLSearchParams(location.search).get('shell');
  if (!installedShellVersion) return;

  fetch('/api/app/version')
    .then((r) => (r.ok ? r.json() : null))
    .then((info) => {
      if (!info || !info.apkAvailable) return;
      if (info.version === installedShellVersion) return;

      const banner = document.getElementById('app-update-banner');
      if (!banner) return;
      banner.innerHTML = `
        <span>Nova versão da app disponível (${info.version}).</span>
        <button type="button" id="app-update-btn" class="primary">Atualizar</button>
        <button type="button" id="app-update-dismiss" class="secondary">Depois</button>
      `;
      banner.classList.remove('hidden');
      document.getElementById('app-update-btn').addEventListener('click', () => {
        location.href = info.apkUrl;
      });
      document.getElementById('app-update-dismiss').addEventListener('click', () => {
        banner.classList.add('hidden');
      });
    })
    .catch(() => {});
})();
