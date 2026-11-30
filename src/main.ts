import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { World } from './scene/World'
import { Player } from './character/Player'
import { CHARACTERS, type CharacterConfig } from './config/characters'
import { SPOTS, type SpotConfig } from './data/spots'
import { DEBUG } from './util/debug'
import { audio } from './audio/audioManager'

const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T

const CHECK_KEY = 'yyjz-checked-spots'

let world: World | null = null
let player: Player | null = null
let overview: OrbitControls | null = null
let mode: 'roam' | 'overview' = 'roam'
let selected: CharacterConfig = CHARACTERS[0]
let raf = 0
/** 调试 HUD 面板（?debug=1 常显，~ 键切换） */
let debugPanel: HTMLElement | null = null
let debugPanelVisible = DEBUG

/** 子地图：当前进入的景点；非空时主场景暂停玩家控制，仅保留背景渲染 */
let subSpot: SpotConfig | null = null
/** 已触发过进入的点位：离开半径后才允许再次触发，避免反复弹出 */
let enteredId: string | null = null
/** 靠近触发半径（米） */
const TRIGGER_RADIUS = 7

const raycaster = new THREE.Raycaster()
const pointer = new THREE.Vector2()

/* ---------- 本地打卡 ---------- */
function loadChecked(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(CHECK_KEY) || '[]'))
  } catch {
    return new Set()
  }
}
function saveChecked(set: Set<string>) {
  localStorage.setItem(CHECK_KEY, JSON.stringify([...set]))
}
let checked = loadChecked()

/* ---------- 竖屏横屏引导：仅触屏竖屏时显示遮罩 ---------- */
function detectTouchDevice() {
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    (navigator.maxTouchPoints > 0 && 'ontouchstart' in window)
  )
}
const portraitMq = window.matchMedia('(orientation: portrait)')

/**
 * 竖屏判定：以实时视口宽高比为事实基准（最可靠，iOS/Android 均更新）；
 * 视口尚未就绪时才退回方向媒体查询。不与 mq.matches 做 OR，避免媒体查询
 * 滞后/陈旧状态把横屏误判成竖屏、遮罩撤不掉。
 */
function isPortrait(): boolean {
  const w = window.innerWidth
  const h = window.innerHeight
  if (w > 0 && h > 0) return h > w
  return portraitMq.matches
}

function updateRotateHint() {
  const hint = $('rotate-hint')
  if (!hint) return
  hint.classList.toggle('show', detectTouchDevice() && isPortrait())
}

let orientTimer = 0
/** resize 防抖；旋转后视口重排滞后，延时多次刷新遮罩与画布尺寸兜底 */
function scheduleRotateUpdate() {
  updateRotateHint()
  window.clearTimeout(orientTimer)
  orientTimer = window.setTimeout(updateRotateHint, 120)
}

portraitMq.addEventListener('change', updateRotateHint)
window.addEventListener('resize', scheduleRotateUpdate)
window.addEventListener('orientationchange', () => {
  updateRotateHint()
  // 视口重排有延迟：100/300/600ms 三次刷新遮罩并重排渲染尺寸兜底
  ;[100, 300, 600].forEach((ms) =>
    window.setTimeout(() => {
      updateRotateHint()
      world?.resize()
    }, ms),
  )
})
if (screen.orientation && typeof screen.orientation.addEventListener === 'function') {
  screen.orientation.addEventListener('change', scheduleRotateUpdate)
}
updateRotateHint()

/* ---------- 启动页 ---------- */
function boot() {
  const bar = $('loading-bar')
  let p = 0
  const timer = setInterval(() => {
    p = Math.min(100, p + Math.random() * 22)
    bar.style.width = `${p}%`
    if (p >= 100) {
      clearInterval(timer)
      $('screen-loading').classList.add('hidden')
      $('screen-select').classList.remove('hidden')
      renderCards()
    }
  }, 120)
}

/* ---------- 角色选择 ---------- */
function renderCards() {
  const list = $('card-list')
  list.innerHTML = ''
  CHARACTERS.forEach((c) => {
    const card = document.createElement('div')
    card.className = 'card' + (c.id === selected.id ? ' active' : '')
    const avatarColor = `#${c.color.toString(16).padStart(6, '0')}`
    card.innerHTML = `
      <div class="avatar" style="background:${avatarColor}"></div>
      <h3>${c.name}</h3>
      <p>${c.desc}</p>`
    card.addEventListener('click', () => {
      selected = c
      $<HTMLButtonElement>('btn-enter').disabled = false
      renderCards()
    })
    list.appendChild(card)
  })
}

/* ---------- 调试 HUD ---------- */
function ensureDebugPanel() {
  if (debugPanel) return
  debugPanel = document.createElement('div')
  debugPanel.id = 'debug-panel'
  debugPanel.style.cssText =
    'position:fixed;left:10px;bottom:70px;z-index:9999;font:12px/1.5 monospace;color:#e8f4ff;background:rgba(10,20,35,.78);padding:8px 10px;border-radius:6px;white-space:pre;pointer-events:none;'
  debugPanel.style.display = debugPanelVisible ? 'block' : 'none'
  document.body.appendChild(debugPanel)
}

function updateDebugPanel() {
  if (!debugPanel || !debugPanelVisible || !player) return
  const d = player.getDebugInfo()
  debugPanel.textContent =
    `keys: [${d.keys.join(',')}]\n` +
    `pos: ${d.x.toFixed(2)}, ${d.y.toFixed(2)}, ${d.z.toFixed(2)}\n` +
    `move: ${d.moveX.toFixed(2)}, ${d.moveZ.toFixed(2)}\n` +
    `yaw: ${d.yaw.toFixed(2)}  pitch: ${d.pitch.toFixed(2)}\n` +
    `push: ${d.pushCount}  ground: ${d.onGround}  view: ${d.view}  dist: ${d.camDistance.toFixed(1)}  lock: ${d.cameraLocked}`
}

/* ---------- 进入游戏 ---------- */
function enterGame() {
  $('screen-select').classList.add('hidden')
  $('hud').classList.remove('hidden')
  $('hud-role').textContent = `当前人物：${selected.name}`

  const container = $('app')
  // 清理二次进入时残留的旧画布与标签层
  container.querySelectorAll('canvas, .label-layer').forEach((el) => el.remove())
  world = new World(container)

  SPOTS.forEach((spot) => {
    world!.addSpotMarker(spot)
    if (spot.type === 'sandtable') world!.buildSandtable(spot)
  })

  player = new Player(selected, (x, z) => world!.getHeightAt(x, z))
  // 出生在纵向道路中央开阔段，避免落在随机建筑/树木包围里被碰撞推住
  player.group.position.set(0, 0, 14)
  world.scene.add(player.group)
  ensureDebugPanel()

  overview = new OrbitControls(world.camera, world.renderer.domElement)
  overview.enabled = false
  overview.target.set(0, 0, 0)
  overview.maxPolarAngle = Math.PI / 2.1
  overview.minDistance = 15
  overview.maxDistance = 160

  renderSpotList()
  bindCanvasPick()
  // 挂载静态 BGM 轨道；无授权素材时回退程序化氛围音
  audio.setBgmTrack('/audio/bgm.wav')
  // 首次用户交互（点击/按键）解锁 AudioContext 并启动 BGM
  const unlockAudio = () => audio.unlock()
  window.addEventListener('pointerdown', unlockAudio, { once: true })
  window.addEventListener('keydown', unlockAudio, { once: true })
  // 调试句柄：便于在浏览器控制台读取内部状态，定位后可移除
  ;(window as unknown as Record<string, unknown>).__debug = {
    get player() { return player },
    get world() { return world },
    get mode() { return mode },
    get subSpot() { return subSpot },
    get overviewEnabled() { return overview?.enabled ?? null },
    enterSub: (id: string) => {
      const s = SPOTS.find((x) => x.id === id)
      if (s) enterSubMap(s)
    },
  }
  loop()
}

$('btn-enter').addEventListener('click', () => {
  if (!$<HTMLButtonElement>('btn-enter').disabled) enterGame()
})

/* ---------- 景点列表 ---------- */
function renderSpotList() {
  const ul = $('spot-ul')
  ul.innerHTML = ''
  SPOTS.forEach((spot) => {
    const li = document.createElement('li')
    li.dataset.spotId = spot.id
    if (checked.has(spot.id)) li.classList.add('checked')
    li.innerHTML = `${spot.name}<span class="tag">${spot.category}</span>`
    li.addEventListener('click', () => {
      // 定位到景点：切俯瞰模式并同步控件目标，避免跟随相机把视角拉回角色身后
      setMode('overview')
      focusSpot(spot)
      showInfo(spot)
    })
    ul.appendChild(li)
  })
}

/* ---------- 信息面板 ---------- */
function showInfo(spot: SpotConfig) {
  $('info-title').textContent = spot.name
  $('info-desc').textContent = spot.desc
  audio.playNarration(spot.id)
  const img = $<HTMLImageElement>('info-img')
  if (spot.image) {
    img.src = spot.image
    img.style.display = 'block'
  } else {
    img.style.display = 'none'
  }
  $('info-panel').classList.remove('hidden')
  if (spot.checkable && !checked.has(spot.id)) {
    checked.add(spot.id)
    saveChecked(checked)
    document.querySelectorAll<HTMLElement>('#spot-ul li').forEach((li) => {
      if (li.dataset.spotId === spot.id) li.classList.add('checked')
    })
  }
}
$('info-close').addEventListener('click', () => $('info-panel').classList.add('hidden'))

/* ---------- 子地图：靠近地标进入 ---------- */
function markChecked(spot: SpotConfig) {
  if (spot.checkable && !checked.has(spot.id)) {
    checked.add(spot.id)
    saveChecked(checked)
    document.querySelectorAll<HTMLElement>('#spot-ul li').forEach((li) => {
      if (li.dataset.spotId === spot.id) li.classList.add('checked')
    })
  }
}

function enterSubMap(spot: SpotConfig) {
  subSpot = spot
  enteredId = spot.id
  markChecked(spot)
  world?.showSubMap(spot)
  audio.pauseBgm()
  audio.playNarration(spot.id)
  $('submap-title').textContent = spot.name
  $('submap-desc').textContent = spot.desc
  const img = $<HTMLImageElement>('submap-img')
  if (spot.image) {
    img.src = spot.image
    img.style.display = 'block'
  } else {
    img.style.display = 'none'
  }
  $('submap').classList.remove('hidden')
  document.body.classList.add('submap-open')
}

function exitSubMap() {
  if (!subSpot || !player) return
  world?.hideSubMap()
  audio.resumeBgm()
  // 把玩家放到点位外侧，避免返回瞬间又落进触发半径
  const [x, z] = subSpot.position
  const exitedId = subSpot.id
  const dx = player.group.position.x - x
  const dz = player.group.position.z - z
  const len = Math.hypot(dx, dz) || 1
  const back = 10
  player.group.position.x = x + (dx / len) * back
  player.group.position.z = z + (dz / len) * back
  subSpot = null
  // 退出后先锁住该点位，等玩家真正走出触发半径再解锁，避免原地立刻重新进入
  enteredId = exitedId
  $('submap').classList.add('hidden')
  document.body.classList.remove('submap-open')
}

/** 漫游中检测玩家是否靠近可进入景点 */
function checkNearSpot() {
  if (!player || subSpot) return
  const px = player.group.position.x
  const pz = player.group.position.z
  for (const spot of SPOTS) {
    if (!spot.checkable) continue
    const [x, z] = spot.position
    const dx = px - x
    const dz = pz - z
    // 沙盘体量大、碰撞外沿远，触发半径单独放宽
    const radius = spot.type === 'sandtable' ? 18 : TRIGGER_RADIUS
    if (dx * dx + dz * dz < radius * radius) {
      if (enteredId !== spot.id) enterSubMap(spot)
      return
    }
  }
  // 离开所有点位半径后清除触发标记，允许下次再进入
  enteredId = null
}

$('submap-back').addEventListener('click', exitSubMap)
$('submap-close').addEventListener('click', exitSubMap)

/* ---------- 画布拾取 ---------- */
function bindCanvasPick() {
  const el = world!.renderer.domElement
  el.addEventListener('click', (e) => {
    if (!world) return
    pointer.x = (e.clientX / el.clientWidth) * 2 - 1
    pointer.y = -(e.clientY / el.clientHeight) * 2 + 1
    raycaster.setFromCamera(pointer, world.camera)
    const hits = raycaster.intersectObjects(world.getPickables(), false)
    if (hits.length > 0) {
      const id = hits[0].object.userData.spotId as string
      const spot = SPOTS.find((s) => s.id === id)
      if (spot) showInfo(spot)
    }
  })
}

/* ---------- 视角切换 ---------- */
function setMode(next: 'roam' | 'overview') {
  mode = next
  overview!.enabled = next === 'overview'
  $('btn-view').textContent = mode === 'roam' ? '切换俯瞰' : '切换漫游'
  // 俯瞰模式隐藏地面方向箭头与屏幕中心准心
  player?.setOverviewHidden(next === 'overview')
  const domCross = document.getElementById('crosshair')
  if (domCross) domCross.style.display = next === 'overview' ? 'none' : 'block'
}

/** 定位到指定点位：同步相机机位与 OrbitControls 目标，避免被控件回弹 */
function focusSpot(spot: SpotConfig) {
  const [x, z] = spot.position
  world?.flyTo(spot.position)
  if (overview) {
    overview.target.set(x, world?.getHeightAt(x, z) ?? 0, z)
    overview.update()
  }
}

$('btn-view').addEventListener('click', () => {
  const next = mode === 'roam' ? 'overview' : 'roam'
  setMode(next)
  if (next === 'overview') world?.frameOverview()
})

/* ---------- ~ 键：隐藏 / 显示鼠标光标 ---------- */
let cursorHidden = false
window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyBackquote') {
    cursorHidden = !cursorHidden
    document.body.style.cursor = cursorHidden ? 'none' : ''
    debugPanelVisible = !debugPanelVisible
    if (debugPanel) debugPanel.style.display = debugPanelVisible ? 'block' : 'none'
    e.preventDefault()
  }
})

/* ---------- 视角 / 时段 / 天气 ---------- */
const TIME_PRESETS = [
  { label: '清晨', t: 0.25 },
  { label: '正午', t: 0.5 },
  { label: '黄昏', t: 0.75 },
  { label: '夜晚', t: 0.95 },
]
let timeIdx = 1
let weather: 'clear' | 'fog' = 'clear'

const btnCamera = $<HTMLButtonElement>('btn-camera')
const btnLock = $<HTMLButtonElement>('btn-lock')
const btnMute = $<HTMLButtonElement>('btn-mute')
const btnTime = $<HTMLButtonElement>('btn-time')
const btnWeather = $<HTMLButtonElement>('btn-weather')

function toggleCamera() {
  const v = player?.cycleView() ?? 'back'
  btnCamera.textContent = v === 'first' ? '第一人称' : v === 'front' ? '正面视角' : '后背视角'
}
function toggleLock() {
  const locked = player?.toggleCameraLock() ?? false
  btnLock.textContent = locked ? '解锁视角' : '锁定视角'
}
function toggleMute() {
  const muted = !audio.isMuted
  audio.setMuted(muted)
  btnMute.textContent = muted ? '取消静音' : '静音'
}
function cycleTime() {
  timeIdx = (timeIdx + 1) % TIME_PRESETS.length
  world?.setTimeOfDay(TIME_PRESETS[timeIdx].t)
  btnTime.textContent = TIME_PRESETS[timeIdx].label
}
function toggleWeather() {
  weather = weather === 'clear' ? 'fog' : 'clear'
  world?.setWeather(weather)
  btnWeather.textContent = weather === 'clear' ? '晴天' : '雾天'
}

btnCamera.addEventListener('click', toggleCamera)
btnLock.addEventListener('click', toggleLock)
btnMute.addEventListener('click', toggleMute)
btnWeather.addEventListener('click', toggleWeather)
btnTime.addEventListener('click', cycleTime)

/* ---------- 设置二级菜单：展开/收起，点击外部关闭 ---------- */
const btnSettings = $<HTMLButtonElement>('btn-settings')
const settingsMenu = $('settings-menu')
btnSettings.addEventListener('click', (e) => {
  e.stopPropagation()
  settingsMenu.classList.toggle('hidden')
})
// 用 pointerdown 捕获阶段关闭：3D 画布的 touchstart 会 preventDefault，click 不会合成
document.addEventListener(
  'pointerdown',
  (e) => {
    const target = e.target as Node
    if (
      !settingsMenu.classList.contains('hidden') &&
      !settingsMenu.contains(target) &&
      target !== btnSettings
    ) {
      settingsMenu.classList.add('hidden')
    }
  },
  true,
)

/* ---------- 触屏跳跃键（等效空格） ---------- */
const btnJump = $<HTMLButtonElement>('btn-jump')
btnJump.addEventListener('pointerdown', (e) => {
  e.preventDefault()
  player?.requestJump()
})

window.addEventListener('keydown', (e) => {
  if (e.code === 'KeyV' || e.code === 'F5') { e.preventDefault(); toggleCamera() }
  else if (e.code === 'KeyT') cycleTime()
  else if (e.code === 'KeyN') toggleWeather()
  else if (e.code === 'KeyL') toggleLock()
})

/* ---------- 返回选角 ---------- */
$('btn-back').addEventListener('click', () => {
  cancelAnimationFrame(raf)
  cursorHidden = false
  document.body.style.cursor = ''
  subSpot = null
  enteredId = null
  $('submap').classList.add('hidden')
  player?.dispose()
  overview?.dispose()
  world?.dispose()
  debugPanel?.remove()
  debugPanel = null
  world = null
  player = null
  overview = null
  $('hud').classList.add('hidden')
  $('screen-select').classList.remove('hidden')
})

/* ---------- 主循环 ---------- */
const frameClock = new THREE.Clock()
function loop() {
  raf = requestAnimationFrame(loop)
  // 真实帧间隔并钳制上限，避免高刷屏按帧数放大移动速度
  const dt = Math.min(frameClock.getDelta(), 0.05)
  if (!world) return

  if (subSpot) {
    // 子地图覆盖层打开：主场景背景继续渲染，暂停玩家控制
  } else if (mode === 'roam' && player) {
    player.update(dt, world.camera, world.bound, world.getObstacles(), world.getOccluders())
    checkNearSpot()
  } else if (overview) {
    overview.update()
  }
  updateDebugPanel()
  world.update(dt)
}

/* ---------- 自适应 ---------- */
window.addEventListener('resize', () => world?.resize())

/* ---------- WebGL 可用性检测 ---------- */
function webGLAvailable(): boolean {
  try {
    const c = document.createElement('canvas')
    return !!(
      window.WebGLRenderingContext &&
      (c.getContext('webgl2') || c.getContext('webgl'))
    )
  } catch {
    return false
  }
}

if (!webGLAvailable()) {
  $('screen-loading').classList.add('hidden')
  $('screen-nogl').classList.remove('hidden')
} else {
  boot()
}
