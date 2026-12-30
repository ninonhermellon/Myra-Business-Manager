const CACHE_NAME = 'myra-cache-v2';
const ASSETS = ['/', '/index.html', '/css/styles.css', '/js/app.js', '/js/config.js'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE_NAME).then(c => c.addAll(ASSETS)));
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (url.pathname.match(/\.(css|js|png|jpg|woff2)$/)) {
    e.respondWith(caches.match(e.request).then(r => r || fetch(e.request)));
    return;
  }
  if (url.hostname.includes('supabase.co')) {
    e.respondWith(
      fetch(e.request).then(r => {
        const c = r.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(e.request, c));
        return r;
      }).catch(() => caches.match(e.request))
    );
  }
});
