// 通过 adb forward 的 Chrome DevTools 端口在真机页面上执行 JS
// 用法: node cdp_eval.mjs "<表达式>" [pageIndex]
const expr = process.argv[2] || '1'
const idx = process.argv[3] || '1'

const targets = await (await fetch('http://127.0.0.1:9222/json')).json()
const t = /^\d+$/.test(idx)
  ? targets.find((x) => x.id === idx) || targets[0]
  : targets.find((x) => x.url.includes(idx)) || targets[0]
const ws = new WebSocket(t.webSocketDebuggerUrl)
let id = 0
const pending = new Map()

function send(method, params = {}) {
  return new Promise((resolve) => {
    const mid = ++id
    pending.set(mid, resolve)
    ws.send(JSON.stringify({ id: mid, method, params }))
  })
}

ws.onmessage = (ev) => {
  const msg = JSON.parse(ev.data)
  if (msg.id && pending.has(msg.id)) {
    pending.get(msg.id)(msg)
    pending.delete(msg.id)
  }
}

await new Promise((r) => (ws.onopen = r))
await send('Runtime.enable')
const res = await send('Runtime.evaluate', {
  expression: expr,
  returnByValue: true,
  awaitPromise: true,
  userGesture: true,
})
console.log(JSON.stringify(res.result, null, 2))
ws.close()
