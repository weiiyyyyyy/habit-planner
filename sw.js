// 離線快取：改了任何檔案就把 VERSION 加一，手機才會抓到新版。
const VERSION = 'v9';
const FILES = ['./', 'index.html', 'css/style.css', 'js/app.js', 'js/planner.js', 'js/store.js', 'js/rise.js', 'js/ics.js', 'js/weeks.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];

// cache: 'reload' = 跳過瀏覽器自己的快取，確保存下來的是同一版的檔案
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(FILES.map((f) => new Request(f, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// 先用網路拿最新版，沒網路時才用快取。
// cache: 'no-cache' = 每次都先跟網站確認有沒有新版，避免新舊檔案混用
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    fetch(e.request, { cache: 'no-cache' }).then((r) => {
      const copy = r.clone();
      if (new URL(e.request.url).origin === location.origin) caches.open(VERSION).then((c) => c.put(e.request, copy));
      return r;
    }).catch(() => caches.match(e.request).then((m) => m || caches.match('index.html')))
  );
});
