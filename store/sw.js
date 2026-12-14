// يحفظ ملفات التطبيق لتفتح بسرعة؛ البيانات نفسها تأتي دائماً من قاعدة البيانات
const CACHE = 'store-v1';
const SHELL = [
  './', 'index.html', 'admin.html', 'css/style.css',
  'js/db.js', 'js/ui.js', 'js/user.js', 'js/admin.js', 'js/firebase-config.js',
  'manifest-user.json', 'manifest-admin.json',
  'icons/user-192.png', 'icons/admin-192.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// الشبكة أولاً (لتصل التحديثات فوراً)، والنسخة المحفوظة عند انقطاع الإنترنت
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
