const CACHE_NAME = 'plaggo-mip-pwa-v179';

const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './css/styles.css',
  './assets/plaggo-mark.png',
  './assets/plaggo-logo.png',
  './assets/icon-192.svg',
  './assets/icon-512.svg',
  './js/app.js',
  './js/supabaseClient.js',
  './js/offlineDb.js',
  './js/regions.js',
  './js/store.js',
  './js/seedData.js',
  './js/utils.js',
  './js/icons.js',
  './js/qr.js',
  './js/components/aiAssistant.js',
  './js/components/croquisEditor.js',
  './js/components/documentExporter.js',
  './js/components/errorReporter.js',
  './js/components/loginVerifier.js',
  './js/components/modal.js',
  './js/components/notificationsBell.js',
  './js/components/signaturePad.js',
  './js/components/trashSuction.js',
  './js/modules/dashboard.js',
  './js/modules/clients.js',
  './js/modules/clientPortal.js',
  './js/modules/quotes.js',
  './js/modules/serviceConfirmation.js',
  './js/modules/quoteApproval.js',
  './js/modules/workOrders.js',
  './js/modules/fieldReport.js',
  './js/modules/certificates.js',
  './js/modules/teamSettings.js',
  './js/modules/customization.js',
  './js/modules/superAdmin.js',
  './js/modules/trends.js',
  './js/modules/inventory.js',
  './js/modules/billing.js',
  './js/modules/auditFolder.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.status === 200) {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request).then((cached) => cached || caches.match('./index.html')))
  );
});
