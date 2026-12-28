// Simpan rangka apps sahaja. Nama dan gambar keluarga tidak pernah masuk ke cache ini.
const CACHE = 'rangka-v26';
const SHELL = [
  '/',
  '/style.css',
  '/app.js',
  '/art.js',
  '/photo.js',
  '/glass.js',
  '/lingkaran.webp',
  '/giliran.js',
  '/pesan.js',
  '/tree.js',
  '/versi.js',
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/fonts/el-messiri-latin-600-normal.woff2',
  '/fonts/figtree-latin-wght-normal.woff2',
];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim())
      .then(() => self.clients.matchAll({ type: 'window' }))
      // Halaman yang masih menggunakan kod lama akan menawarkan "Kemas kini"; lihat versi.js.
      .then((pages) => pages.forEach((page) => page.postMessage({ version: CACHE }))),
  );
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== location.origin || !SHELL.includes(url.pathname)) return;
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          event.waitUntil(caches.open(CACHE).then((cache) => cache.put(url.pathname, copy)));
        }
        return response;
      })
      .catch(async () => (await caches.match(url.pathname)) ?? Response.error()),
  );
});
