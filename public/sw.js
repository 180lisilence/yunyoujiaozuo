/**
 * 云游天下 Service Worker —— 离线可用与瓦片/模型缓存。
 *
 * 缓存分层：
 *  1) 预缓存壳：index.html + 构建产物 JS/CSS（壳优先，保证二次进入可打开）。
 *  2) tiles/ 瓦片：stale-while-revalidate（先用缓存、后台更新）。
 *  3) models/ GLB：cache-first（体积大、变动少，命中缓存即不再回源）。
 *  4) audio / 图片：network-first，短缓存兜底。
 *  5) 未命中且离线：HTML 之外的资源返回 404 语义响应（由前端提示“离线，该区域暂不可用”）。
 *
 * 回退：改 VERSION 号即清旧缓存强制更新；或在 index.html 注释注册代码即停用。
 */

const VERSION = 'pwa-v1.0.0'
const SHELL_CACHE = `yyjz-shell-${VERSION}`
const TILES_CACHE = `yyjz-tiles-${VERSION}`
const MODEL_CACHE = `yyjz-models-${VERSION}`
const AUX_CACHE = `yyjz-aux-${VERSION}`

// 预缓存壳地址。构建产物文件名带 hash，运行时由 SW 安装时通过入口 HTML 反扫收集；
// 这里固定入口，其余 hash 资源在首次访问后进入按需缓存。
const SHELL_URLS = [
  './',
  './index.html',
]

const BASE = self.location.pathname.replace(/sw\.js$/, '')

function cacheNameFor(url) {
  if (url.pathname.includes('/tiles/')) return TILES_CACHE
  if (url.pathname.includes('/models/')) return MODEL_CACHE
  if (url.pathname.includes('/audio/') || url.pathname.includes('/spot-images/') || url.pathname.includes('/landmark-images/')) return AUX_CACHE
  return SHELL_CACHE
}

async function put(cacheName, request, response) {
  const cache = await caches.open(cacheName)
  await cache.put(request, response)
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then((cache) => cache.addAll(SHELL_URLS.map((u) => new URL(u, BASE).href)))
      .then(() => self.skipWaiting())
  )
})

self.addEventListener('activate', (event) => {
  const keep = new Set([SHELL_CACHE, TILES_CACHE, MODEL_CACHE, AUX_CACHE])
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !keep.has(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  )
})

self.addEventListener('fetch', (event) => {
  const request = event.request
  if (request.method !== 'GET') return
  const url = new URL(request.url)
  if (url.origin !== self.location.origin) return // 不拦截跨域 CDN

  // 预缓存壳：network-first，回退缓存
  if (url.pathname === self.location.pathname.replace(/sw\.js$/, 'index.html') || url.pathname.endsWith('/') || url.pathname.endsWith('.html')) {
    event.respondWith(
      fetch(request)
        .then((res) => {
          const copy = res.clone()
          put(SHELL_CACHE, request, copy)
          return res
        })
        .catch(() => caches.match(request))
    )
    return
  }

  const target = cacheNameFor(url)

  // 瓦片：stale-while-revalidate
  if (target === TILES_CACHE) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const fetched = fetch(request)
          .then((res) => {
            if (res && res.ok) put(TILES_CACHE, request, res.clone())
            return res
          })
          .catch(() => cached)
        return cached || fetched
      })
    )
    return
  }

  // 模型：cache-first
  if (target === MODEL_CACHE) {
    event.respondWith(
      caches.match(request).then((cached) => cached || fetch(request).then((res) => {
        if (res && res.ok) put(MODEL_CACHE, request, res.clone())
        return res
      }))
    )
    return
  }

  // 其余资源：network-first，失败回缓存；离线未命中给出 404 响应
  event.respondWith(
    fetch(request)
      .then((res) => {
        if (res && res.ok) put(target, request, res.clone())
        return res
      })
      .catch(() => caches.match(request).then((cached) => cached || new Response('离线，该区域暂不可用', { status: 404, statusText: 'Offline' })))
  )
})
