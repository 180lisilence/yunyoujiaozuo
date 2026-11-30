// 进入游戏并打开子地图，等待瓦片加载后截图
const out = process.argv[2] || 'shot.png'
const id = process.argv[3] || 'yuntaishan'
const targets = await (await fetch('http://127.0.0.1:9222/json')).json()
const t = targets.find((x) => x.type === 'page' && x.url.includes('localhost:4173')) || targets.find((x) => x.type === 'page')
const ws = new WebSocket(t.webSocketDebuggerUrl)
let mid = 0
const pending = new Map()
const send = (method, params = {}) => new Promise((res) => { const i = ++mid; pending.set(i, res); ws.send(JSON.stringify({ id: i, method, params })) })
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.method === 'Runtime.consoleAPICalled') { const a = (m.params.args || []).map(x => x.value ?? x.description ?? '').join(' '); console.log('CONSOLE', m.params.type, a.slice(0, 400)) } if (m.method === 'Runtime.exceptionThrown') console.log('EXCEPTION', JSON.stringify(m.params.exceptionDetails).slice(0, 600)); if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id) } }
await new Promise((r) => (ws.onopen = r))
await send('Page.enable')
await send('Runtime.enable')
await send('Network.enable')
await send('Network.setCacheDisabled', { cacheDisabled: true })
await send('Page.bringToFront')
await send('Page.reload', { ignoreCache: true })
await new Promise((r) => setTimeout(r, 8000))

async function evalJs(expression) {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, userGesture: true })
  if (r.result?.exceptionDetails) console.log('ERR', JSON.stringify(r.result.exceptionDetails).slice(0, 500))
  return r.result?.result?.value
}

await evalJs(`(() => {
  document.querySelectorAll('.char-card')[0]?.click();
  const b = document.querySelector('#btn-enter'); if (b) { b.disabled = false; b.click(); }
  return 'entered';
})()`)
await new Promise((r) => setTimeout(r, 4000))
await evalJs(`__debug.enterSub('${id}'); 'ok'`)
await new Promise((r) => setTimeout(r, 3000))
await evalJs(`__debug.world.subGroup.traverse(o=>{if(o.userData.isFallbackVisual)o.visible=false}); 'hidden'`)
await new Promise((r) => setTimeout(r, 6000))
const tiles = await evalJs(`(() => { const w=__debug.world; const t=w.tilesRenderer; let box=null,n=0; t.group.traverse(o=>{if(o.isMesh){n++;o.geometry.computeBoundingBox();box=o.geometry.boundingBox}}); return {has:!!t, root:!!w.tilesRoot, err: w.__tilesErr||'', n, box: box?[box.min.toArray(),box.max.toArray()]:null}; })()`)
console.log('tiles', JSON.stringify(tiles))
const shot = await send('Page.captureScreenshot', { format: 'png' })
const fs = await import('node:fs')
fs.writeFileSync(out, Buffer.from(shot.result.data, 'base64'))
console.log('saved', out)
ws.close()
