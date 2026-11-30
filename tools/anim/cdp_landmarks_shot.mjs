// 主地图地标层验收：进入游戏 → 切俯瞰 → 打开地标页签 → 截图
const out = process.argv[2] || 'tools/anim/landmarks-overview.png'
const targets = await (await fetch('http://127.0.0.1:9222/json')).json()
const t = targets.find((x) => x.type === 'page' && x.url.includes('localhost:4173')) || targets.find((x) => x.type === 'page')
if (!t) throw new Error('no page target')
const ws = new WebSocket(t.webSocketDebuggerUrl)
let mid = 0
const pending = new Map()
const send = (method, params = {}) => new Promise((res) => { const i = ++mid; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })) })
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data)
  if (m.method === 'Runtime.consoleAPICalled') console.log('CONSOLE', m.params.type, (m.params.args || []).map(x => x.value ?? x.description ?? '').join(' ').slice(0, 300))
  if (m.method === 'Runtime.exceptionThrown') console.log('EXCEPTION', JSON.stringify(m.params.exceptionDetails).slice(0, 500))
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) }
}
await new Promise((r) => (ws.onopen = r))
for (const m of ['Page.enable', 'Runtime.enable', 'Network.enable']) await send(m)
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
  const card = document.querySelector('.card'); card?.click();
  const b = document.querySelector('#btn-enter'); if (b) { b.disabled = false; b.click(); }
  return 'ok';
})()`))
await new Promise((r) => setTimeout(r, 5000))
console.log('state', JSON.stringify(await evalJs(`(() => ({
  markers: __debug.world.landmarkMarkers.length,
  labels: __debug.world.landmarkMarkers.map(x=>x.label.visible).filter(Boolean).length,
  panelItems: document.querySelectorAll('#landmark-ul li').length,
  count: document.querySelector('#landmark-count')?.textContent
}))()`)))
await evalJs(`document.querySelector('#btn-view')?.click(); 'overview'`)
await new Promise((r) => setTimeout(r, 1500))
await evalJs(`document.querySelector('#tab-landmarks')?.click(); 'landmarks'`)
await new Promise((r) => setTimeout(r, 1500))
const shot = await send('Page.captureScreenshot', { format: 'png' })
const fs = await import('node:fs')
fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'))
console.log('saved', out)

// 点第一条地标，验证信息卡
console.log('click', await evalJs(`(() => { document.querySelector('#landmark-ul li')?.click(); return 'ok' })()`))
await new Promise((r) => setTimeout(r, 1500))
console.log('info', JSON.stringify(await evalJs(`(() => ({
  title: document.querySelector('#info-title')?.textContent,
  meta: document.querySelector('#info-meta')?.textContent,
  action: document.querySelector('#info-action')?.textContent,
  actionHidden: document.querySelector('#info-action')?.classList.contains('hidden')
}))()`)))
const shot2 = await send('Page.captureScreenshot', { format: 'png' })
fs.writeFileSync(out.replace('.png', '-info.png'), Buffer.from(shot2.result.data, 'base64'))
console.log('saved', out.replace('.png', '-info.png'))
ws.close()
