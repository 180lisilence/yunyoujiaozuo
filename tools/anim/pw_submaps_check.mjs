// 云主机 Playwright 验收：手机横屏信息卡按钮 + 5 个地标子地图入口
import pw from '/opt/vm/preinstall/npm-global/lib/node_modules/playwright/index.js'
const { chromium } = pw
const base = process.env.BASE_URL || 'http://127.0.0.1:4173'

const browser = await chromium.launch({
  headless: true,
  executablePath: '/usr/local/bin/chromium',
  args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-proxy-server'],
})
const page = await browser.newPage({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 1, isMobile: true })
const errors = []
page.on('pageerror', (e) => errors.push(String(e)))
await page.goto(base + '/?t=' + Date.now(), { waitUntil: 'domcontentloaded', timeout: 30000 })
await page.waitForTimeout(2500)
await page.click('.card')
await page.evaluate(() => {
  const b = document.querySelector('#btn-enter')
  if (b) { b.disabled = false; b.click() }
})
await page.waitForTimeout(5000)
await page.evaluate(() => document.querySelector('#btn-view')?.click())
await page.evaluate(() => document.querySelector('#tab-landmarks')?.click())
await page.waitForTimeout(800)

async function clickLandmark(name) {
  await page.evaluate((n) => {
    const li = [...document.querySelectorAll('#landmark-ul li')].find((x) => x.textContent.includes(n))
    li?.click()
  }, name)
  await page.waitForTimeout(900)
  return page.evaluate(() => {
    const panel = document.querySelector('#info-panel').getBoundingClientRect()
    const action = document.querySelector('#info-action').getBoundingClientRect()
    return {
      title: document.querySelector('#info-title')?.textContent,
      meta: document.querySelector('#info-meta')?.textContent,
      image: document.querySelector('#info-img')?.getAttribute('src'),
      actionHidden: document.querySelector('#info-action')?.classList.contains('hidden'),
      panel: [Math.round(panel.x), Math.round(panel.y), Math.round(panel.width), Math.round(panel.height)],
      action: [Math.round(action.x), Math.round(action.y), Math.round(action.width), Math.round(action.height)],
      actionVisible: !document.querySelector('#info-action')?.classList.contains('hidden') && action.top >= 0 && action.bottom <= 390,
    }
  })
}

const mobileInfo = await clickLandmark('陈家沟')
await page.screenshot({ path: 'tools/anim/pw-mobile-info.png' })
console.log('MOBILE_INFO', JSON.stringify(mobileInfo))
await page.evaluate(() => document.querySelector('#info-action')?.click())
await page.waitForTimeout(3000)
const mobileSub = await page.evaluate(() => ({
  sub: window.__debug?.subSpot?.id ?? null,
  title: document.querySelector('#submap-title')?.textContent,
  hidden: document.querySelector('#submap')?.classList.contains('hidden'),
  tiles: Boolean(window.__debug?.world?.tilesRenderer),
  back: (() => { const r=document.querySelector('#submap-back').getBoundingClientRect(); return [Math.round(r.x),Math.round(r.y),Math.round(r.width),Math.round(r.height), r.bottom<=390] })(),
  jumpDisplay: getComputedStyle(document.querySelector('#btn-jump')).display,
}))
console.log('MOBILE_SUB', JSON.stringify(mobileSub))
await page.screenshot({ path: 'tools/anim/pw-mobile-submap.png' })
await page.evaluate(() => document.querySelector('#submap-back')?.click())
await page.waitForTimeout(600)

const desktop = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 })
desktop.on('pageerror', (e) => errors.push(String(e)))
await desktop.goto(base + '/?t=' + Date.now(), { waitUntil: 'domcontentloaded', timeout: 30000 })
await desktop.waitForTimeout(2500)
await desktop.click('.card')
await desktop.evaluate(() => {
  const b = document.querySelector('#btn-enter')
  if (b) { b.disabled = false; b.click() }
})
await desktop.waitForTimeout(5000)
await desktop.evaluate(() => document.querySelector('#btn-view')?.click())
await desktop.evaluate(() => document.querySelector('#tab-landmarks')?.click())
await desktop.waitForTimeout(800)
const names = ['峰林峡', '青龙峡', '陈家沟', '嘉应观', '西大井1919']
const results = []
for (const name of names) {
  await desktop.evaluate((n) => {
    const li = [...document.querySelectorAll('#landmark-ul li')].find((x) => x.textContent.includes(n))
    li?.click()
  }, name)
  await desktop.waitForTimeout(900)
  const info = await desktop.evaluate(() => ({
    title: document.querySelector('#info-title')?.textContent,
    meta: document.querySelector('#info-meta')?.textContent,
    actionHidden: document.querySelector('#info-action')?.classList.contains('hidden'),
    image: document.querySelector('#info-img')?.getAttribute('src'),
  }))
  await desktop.evaluate(() => document.querySelector('#info-action')?.click())
  await desktop.waitForTimeout(2600)
  const state = await desktop.evaluate(() => ({
    sub: window.__debug?.subSpot?.id ?? null,
    title: document.querySelector('#submap-title')?.textContent,
    hidden: document.querySelector('#submap')?.classList.contains('hidden'),
    tiles: Boolean(window.__debug?.world?.tilesRenderer),
    model: (() => {
      const m = window.__debug?.world?.subGroup?.children.find((c) => c.userData?.sharedAsset)
      return m ? { visible: m.visible, y: m.position.y, scale: m.scale.x } : null
    })(),
  }))
  results.push({ name, info, state })
  if (name === '峰林峡') await desktop.screenshot({ path: 'tools/anim/pw-desktop-fenglinxia.png' })
  await desktop.evaluate(() => document.querySelector('#submap-back')?.click())
  await desktop.waitForTimeout(600)
}
console.log('DESKTOP_RESULTS', JSON.stringify(results, null, 2))
console.log('PAGE_ERRORS', JSON.stringify(errors))
await browser.close()
