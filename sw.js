/* ऐप की फाइलें फोन में रखता है। कोई फाइल बदलें तो VERSION बढ़ाएँ, तभी फोन में नया वर्जन आएगा। */
const VERSION = 'pacs-v3';
const FILES = ['./', 'index.html', 'privacy.html', 'manifest.webmanifest', 'css/style.css',
  'js/calc.js', 'js/db.js', 'js/export.js', 'js/config.js', 'js/sync.js', 'js/app.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/maskable-512.png',
  ...['400', '600', '700'].flatMap(w => [`fonts/mukta-devanagari-${w}-normal.woff2`, `fonts/mukta-latin-${w}-normal.woff2`])];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(VERSION).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('pacs-') && k !== VERSION).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return; // Google Sheet की कॉल सीधे जाए
  e.respondWith(caches.open(VERSION).then(async c =>
    (e.request.mode === 'navigate' && !u.pathname.endsWith('/privacy.html') ? await c.match('index.html') : await c.match(e.request, { ignoreSearch: true })) || fetch(e.request)));
});
