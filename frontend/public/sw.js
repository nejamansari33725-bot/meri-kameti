const CACHE_VERSION = 'apnaclub-shell-v1'
const SHELL_URLS = [
  '/manifest.webmanifest',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
  '/icons/apple-touch-icon.png',
  '/icons/favicon-64.png',
]

const OFFLINE_HTML = `<!DOCTYPE html>
<html lang="hi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Apna Club — Offline</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; background: #f8fafc; color: #0f172a; margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 20px; }
    .card { background: #fff; border: 1px solid #e2e8f0; border-radius: 20px; max-width: 360px; width: 100%; padding: 28px 22px; text-align: center; box-shadow: 0 12px 30px rgba(15, 23, 42, 0.08); }
    img { width: 76px; height: 76px; border-radius: 18px; margin-bottom: 12px; }
    h1 { font-size: 20px; margin: 0 0 8px; color: #065f46; }
    p { font-size: 14px; color: #475569; line-height: 1.5; margin: 0 0 18px; }
    button { background: #059669; color: #fff; border: 0; border-radius: 12px; padding: 11px 20px; font-weight: 700; font-size: 14px; cursor: pointer; width: 100%; }
  </style>
</head>
<body>
  <div class="card">
    <img src="/icons/icon-192.png" alt="Apna Club" />
    <h1>इंटरनेट कनेक्शन बंद है</h1>
    <p>Apna Club का ताज़ा हिसाब और पेमेंट देखने के लिए कृपया अपना इंटरनेट चालू करें और दोबारा कोशिश करें।</p>
    <button onclick="window.location.reload()">🔄 फिर से कोशिश करें</button>
  </div>
</body>
</html>`

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_VERSION)
      .then((cache) => cache.addAll(SHELL_URLS))
      .catch(() => {})
      .then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE_VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return

  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return

  // Live API data aur uploaded receipts kabhi cache na karein
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/uploads/')) return

  // Navigation requests: Network-first taaki hamesha latest build mile
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .catch(() => caches.match(request).then((res) => res || new Response(OFFLINE_HTML, {
          status: 503,
          headers: { 'Content-Type': 'text/html; charset=utf-8' }
        })))
    )
    return
  }

  // Icons aur hashed static assets: Cache-first with background refresh
  if (url.pathname.startsWith('/icons/') || url.pathname.startsWith('/assets/')) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached
        return fetch(request).then((res) => {
          if (res && res.ok) {
            const copy = res.clone()
            caches.open(CACHE_VERSION).then((cache) => cache.put(request, copy)).catch(() => {})
          }
          return res
        })
      })
    )
  }
})
