/* Service Worker for Good Cat -- caches the app shell so it works offline
   once loaded, and still handles push notifications as before. */
const CACHE_NAME = 'good-cat-v5';
const APP_SHELL = [
  './',
  './index.html',
  './app.js',
  './date-utils.js',
  './cat-images.js',
  './sound.js',
  './schedule-utils.js',
  './styles.css',
  './manifest.json',
  './app-icons/icon-192.png',
  './app-icons/icon-512.png',
  './app-icons/icon-maskable-192.png',
  './app-icons/icon-maskable-512.png',
  './app-icons/apple-touch-icon.png',
  './app-icons/favicon-32.png'
];

self.addEventListener('install', event => {
  self.skipWaiting();
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(APP_SHELL)).catch(()=>{})
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('good-cat-') && k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Network-first for the app shell: this app ships updates often, and a
// cache-first strategy meant devices could sit on stale app.js/index.html
// indefinitely (a device seeing a feature that isn't there yet, or a fix
// that never lands). Always try the network first and cache the fresh
// response; fall back to the cache only when actually offline. Anything to
// /api/ always goes straight to the network -- that data is live, never
// something to serve stale from cache.
self.addEventListener('fetch', event => {
  const req = event.request;
  if(req.method !== 'GET') return;

  const url = new URL(req.url);
  if(url.origin !== self.location.origin || url.pathname.includes('/api/')) return;

  event.respondWith(
    fetch(req).then(res => {
      if(res && res.ok && res.type === 'basic'){
        const copy = res.clone();
        caches.open(CACHE_NAME).then(cache => cache.put(req, copy));
      }
      return res;
    }).catch(() => caches.match(req))
  );
});

self.addEventListener('push', event => {
  let payload = { title: 'Reminder', body: 'You have a reminder' };
  try { payload = event.data.json(); } catch(e) { if(event.data) payload.body = event.data.text(); }
  const title = payload.title || 'Reminder';

  // Boop is the one push type that behaves differently depending on whether
  // the app is actually open: a focused tab gets the animated in-app nudge
  // via postMessage (no OS notification at all), while a closed/backgrounded
  // app gets a plain notification with the same wording. Every other push
  // type (reminders etc) always shows a notification, unchanged.
  if(payload.boop){
    event.waitUntil(
      self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
        const focused = clientList.find(c => c.focused);
        if(focused){
          focused.postMessage({ type: 'boop', body: payload.body || '' });
          return;
        }
        return self.registration.showNotification(title, { body: payload.body || '', data: payload, tag: payload.tag || 'boop' });
      })
    );
    return;
  }

  const options = { body: payload.body || '', data: payload, tag: payload.tag || 'accountability-reminder' };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
    for(const client of clientList){ if(client.url && 'focus' in client) return client.focus(); }
    if(self.clients.openWindow) return self.clients.openWindow(self.registration.scope);
  }));
});
