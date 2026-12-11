// Service worker
// - 前端靜態檔：預先快取；之後 stale-while-revalidate（先用快取，背景更新，下次開啟生效）
// - 縮圖 /img/thumb/*：cache-first（網址含 ?v= 版本，內容不會變）
// - 梗圖列表 /api/memes：network-first，離線時用上次的資料
// - 原圖、分享連結 /s/* 與其他 API：不經過 service worker，原圖交給瀏覽器 HTTP 快取（Cache-Control: private）
//
// 修改前端後若想立刻生效，把 SHELL_VERSION 加 1。

const SHELL_VERSION = 'v8';
const SHELL_CACHE = `shell-${SHELL_VERSION}`;
const THUMB_CACHE = 'thumbs';
const API_CACHE = 'api';

const SHELL_FILES = [
  '/',
  '/styles.css',
  '/manifest.webmanifest',
  '/js/app.js',
  '/js/api.js',
  '/js/search.js',
  '/js/image.js',
  '/js/media.js',
  '/js/tag-input.js',
  '/js/emotions.js',
  '/js/util.js',
  '/icons/icon-192.png',
  '/icons/icon-512.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((c) => c.addAll(SHELL_FILES)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith('shell-') && key !== SHELL_CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.startsWith('/img/thumb/')) {
    event.respondWith(cacheFirst(req, THUMB_CACHE));
  } else if (url.pathname === '/api/memes') {
    event.respondWith(networkFirst(req, API_CACHE));
  } else if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/img/') || url.pathname.startsWith('/s/')) {
    // 交給瀏覽器處理
  } else if (req.mode === 'navigate') {
    event.respondWith(navigate(req));
  } else {
    event.respondWith(staleWhileRevalidate(event, req, SHELL_CACHE));
  }
});

async function cacheFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok) cache.put(req, res.clone()); // 401 等錯誤不快取
  return res;
}

async function networkFirst(req, cacheName) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch {
    const hit = await cache.match(req);
    if (hit) return hit;
    return new Response(JSON.stringify({ error: '目前離線，且沒有快取資料' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    });
  }
}

async function navigate(req) {
  try {
    const res = await fetch(req);
    if (res.ok && new URL(req.url).pathname === '/') {
      const cache = await caches.open(SHELL_CACHE);
      cache.put('/', res.clone());
    }
    return res;
  } catch {
    return (await caches.match('/')) || new Response('目前離線', { status: 503 });
  }
}

async function staleWhileRevalidate(event, req, cacheName) {
  const cache = await caches.open(cacheName);
  const hit = await cache.match(req);
  const network = fetch(req)
    .then((res) => {
      if (res.ok) cache.put(req, res.clone());
      return res;
    })
    .catch(() => null);
  if (hit) {
    event.waitUntil(network);
    return hit;
  }
  return (await network) || new Response('目前離線', { status: 503 });
}
