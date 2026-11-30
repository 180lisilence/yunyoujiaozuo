// 手机横屏（844×390）地标图鉴布局验收
const out = process.argv[2] || 'tools/anim/landmarks-mobile.png'
const targets = await (await fetch('http://127.0.0.1:9222/json')).json()
const t = targets.find((x) => x.type === 'page' && x.url.includes('localhost:4173')) || targets.find((x) => x.type === 'page')
if (!t) throw new Error('no page target')
const ws = new WebSocket(t.webSocketDebuggerUrl)
let mid = 0
const pending = new Map()
const send = (method, params = {}) => new Promise((res) => { const i = ++mid; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })) })
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data)
  if (m.method === 'Runtime.exceptionThrown') console.log('EXCEPTION', JSON.stringify(m.params.exceptionDetails).slice(0, 500))
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) }
}
await new Promise((r) => (ws.onopen = r))
for (const m of ['Page.enable', 'Runtime.enable', 'Network.enable']) await send(m)
await send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1.5, mobile: true })
await send('Network.setCacheDisabled', { cacheDisabled: true })
await send('Page.bringToFront')
await send('Page.reload', { ignoreCache: true })
await new Promise((r) => setTimeout(r, 8000))

async function evalJs(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true })
  if (r.result?.exceptionDetails) console.log('ERR', JSON.stringify(r.result.exceptionDetails).slice(0, 500))
  return r.result?.result?.value
}

console.log('enter', await evalJs(`(() => {
  document.querySelector('.card')?.click();
  const b = document.querySelector('#btn-enter'); if (b) { b.disabled = false; b.click(); }
  return 'ok';
})()`))
await new Promise((r) => setTimeout(r, 5000))
await evalJs(`document.querySelector('#btn-view')?.click(); 'overview'`)
await evalJs(`document.querySelector('#tab-landmarks')?.click(); 'landmarks'`)
await new Promise((r) => setTimeout(r, 1500))
console.log('layout', JSON.stringify(await evalJs(`(() => {
  const p = document.querySelector('#spot-list')?.getBoundingClientRect();
  const info = document.querySelector('#info-panel')?.getBoundingClientRect();
  return { panel: p ? [p.x,p.y,p.width,p.height] : null, infoHidden: document.querySelector('#info-panel')?.classList.contains('hidden'), items: document.querySelectorAll('#landmark-ul li').length };
})()`)))
const shot = await send('Page.captureScreenshot', { format: 'png' })
const fs = await import('node:fs')
fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'))
console.log('saved', out)
ws.close()
