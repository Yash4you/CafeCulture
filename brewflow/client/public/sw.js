self.addEventListener('push', (e) =>
  e.waitUntil(
    self.registration.showNotification('BrewFlow', { body: e.data.json().message, icon: '/mark.svg' }),
  ),
)
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil(self.clients.openWindow('/'))
})
self.addEventListener('fetch', (e) => {
  if (new URL(e.request.url).origin === self.location.origin && e.request.destination === 'image') {
    e.respondWith(
      caches.open('food-v1').then(async (cache) => {
        const hit = await cache.match(e.request)
        if (hit) return hit
        const r = await fetch(e.request)
        if (r.ok) await cache.put(e.request, r.clone())
        return r
      }),
    )
  }
})
