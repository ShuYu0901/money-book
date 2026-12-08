// 離線快取：有網路時永遠拿最新版，離線時才用快取
importScripts('version.js');
const CACHE = 'jizhang-' + self.APP_VERSION;
const ASSETS = ['./', './index.html', './style.css', './app.js', './store.js', './sync.js', './version.js', './charts.js', './manifest.webmanifest', './icon.svg'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return; // Supabase 等外部請求不快取
  // 有網路就拿最新版（並更新快取），沒網路才用快取
  e.respondWith(
    // 一律跟伺服器確認是否有新檔，避免瀏覽器快取留著舊 CSS（換頁請求不能帶參數，所以用網址重抓）
    fetch(e.request.mode === 'navigate' ? e.request.url : e.request, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
        return res;
      })
      .catch(() => caches.match(e.request).then((r) => r || caches.match('./index.html')))
  );
});
