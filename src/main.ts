import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { World } from './scene/World'
import { Player } from './character/Player'
import { CHARACTERS, type CharacterConfig } from './config/characters'
import type { SpotConfig } from './data/spots'
import type { LandmarkConfig } from './data/landmarks'
import type { QuizQuestion } from './data/quiz'
import { loadData } from './data/loader'
import { Minimap } from './scene/Minimap'
import { CARD_TEMPLATES, drawTrailMap, type CardTemplate, type CardPoint } from './logic/memoryCard'
import { DEBUG } from './util/debug'
import { audio } from './audio/audioManager'
import { assetUrl, ASSET_DIRS } from './config/assets'
import { APP_ID, APP_VERSION, EXPORT_FILES, STORAGE_KEYS } from './config/app'

const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T

const CHECK_KEY = STORAGE_KEYS.checkedSpots
const VISIT_KEY = STORAGE_KEYS.visitedLandmarks
/** 足迹时间线：id -> 首次记录时间戳（纯本地，旧版无此键自动空表） */
const TRAIL_KEY = STORAGE_KEYS.trailTimestamps

let world: World | null = null
let player: Player | null = null
/** 2D 导览小地图（方向六） */
let minimap: Minimap | null = null
/** 场景内指向小地图所选点位的指引箭头 */
let guideArrow: THREE.ArrowHelper | null = null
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
/** 当前处于触发半径内、等待玩家主动按键进入的点位（null 表示不在任何点位附近） */
let nearbySpot: SpotConfig | null = null
/** 靠近触发半径（米） */
const TRIGGER_RADIUS = 7

/** 近 30 帧平均 FPS（性能预算观测，仅调试面板可见） */
let fpsFrames = 0
let fpsTime = 0
let fps = 0

/** 左侧面板当前页签与地标分类筛选 */
let panelTab: 'spots' | 'landmarks' = 'spots'
let landmarkFilter = '全部'
/** 信息卡底部按钮当前要进入的点位 */
let infoActionTarget: SpotConfig | null = null
let infoActionLabel = ''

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
  try {
    localStorage.setItem(CHECK_KEY, JSON.stringify([...set]))
  } catch {
    // 隐私模式 / 存储配额满：本地不落盘，不阻断本次会话内打卡
  }
}
let checked = loadChecked()

/** 地标浏览图鉴：点开过信息卡的地标 id（纯本地，与打卡集合分开存储） */
function loadVisited(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(VISIT_KEY) || '[]'))
  } catch {
    return new Set()
  }
}
function saveVisited(set: Set<string>) {
  try {
    localStorage.setItem(VISIT_KEY, JSON.stringify([...set]))
  } catch {
    // 隐私模式 / 配额满：本次会话内保留，不落盘
  }
}
let visited = loadVisited()

/** 运行时业务数据（方向五）：启动时由 loader 异步填充；JSON 失败回退静态内置 */
let SPOTS: SpotConfig[] = []
let LANDMARKS: LandmarkConfig[] = []
let QUIZ: QuizQuestion[] = []

/** 足迹时间线：id -> 首次打卡/浏览时间戳（ms），向后兼容旧版无记录 */
function loadTrail(): Record<string, number> {
  try {
    const raw = JSON.parse(localStorage.getItem(TRAIL_KEY) || '{}')
    return typeof raw === 'object' && raw !== null ? raw : {}
  } catch {
    return {}
  }
}
function saveTrail(map: Record<string, number>) {
  try {
    localStorage.setItem(TRAIL_KEY, JSON.stringify(map))
  } catch {
    // 隐私模式 / 配额满：本次会话内保留，不落盘
  }
}
let trail = loadTrail()

/** 记录一条足迹（已存在则不覆盖首次时间） */
function recordTrail(id: string) {
  if (!trail[id]) {
    trail[id] = Date.now()
    saveTrail(trail)
  }
}

/* ---------- 本地知识问答：进度存 localStorage，纯前端不联网 ---------- */
const QUIZ_KEY = STORAGE_KEYS.quizCorrect
function loadQuizCorrect(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(QUIZ_KEY) || '[]'))
  } catch {
    return new Set()
  }
}
function saveQuizCorrect(set: Set<string>) {
  try {
    localStorage.setItem(QUIZ_KEY, JSON.stringify([...set]))
  } catch {
    // 隐私模式 / 配额满：本次会话内保留
  }
}
let quizCorrect = loadQuizCorrect()
let quizIdx = 0
let quizAnswered = false

function renderQuiz() {
  const body = $('quiz-body')
  const prog = $('quiz-progress')
  if (!body || !prog) return
  prog.textContent = `第 ${Math.min(quizIdx + 1, QUIZ.length)} / ${QUIZ.length} 题 · 已答对 ${quizCorrect.size}`
  const q = QUIZ[quizIdx]
  quizAnswered = false
  body.innerHTML = ''
  const qEl = document.createElement('div')
  qEl.className = 'quiz-q'
  qEl.textContent = q.q
  body.appendChild(qEl)
  const opts = document.createElement('div')
  opts.className = 'quiz-opts'
  q.options.forEach((text, i) => {
    const btn = document.createElement('button')
    btn.textContent = text
    btn.addEventListener('click', () => answerQuiz(i, opts))
    opts.appendChild(btn)
  })
  body.appendChild(opts)
}

function answerQuiz(choice: number, opts: HTMLElement) {
  if (quizAnswered) return
  quizAnswered = true
  const q = QUIZ[quizIdx]
  const buttons = Array.from(opts.querySelectorAll('button'))
  buttons.forEach((b, i) => {
    b.disabled = true
    if (i === q.answer) b.classList.add('correct')
    else if (i === choice) b.classList.add('wrong')
  })
  if (choice === q.answer) {
    if (!quizCorrect.has(q.id)) {
      quizCorrect.add(q.id)
      saveQuizCorrect(quizCorrect)
    }
  }
  const note = document.createElement('div')
  note.className = 'quiz-note'
  note.textContent = (choice === q.answer ? '✅ 答对了。' : '💡 ') + q.note
  $('quiz-body')?.appendChild(note)
  // 下一题 / 结果
  const next = document.createElement('button')
  next.style.cssText = 'margin-top:12px;width:100%;background:#2b4a70;color:#e8eef7;border:none;border-radius:10px;padding:10px;cursor:pointer;'
  next.textContent = quizIdx + 1 < QUIZ.length ? '下一题' : '查看结果'
  next.addEventListener('click', () => {
    if (quizIdx + 1 < QUIZ.length) {
      quizIdx += 1
      renderQuiz()
    } else {
      renderQuizResult()
    }
  })
  $('quiz-body')?.appendChild(next)
}

function renderQuizResult() {
  const body = $('quiz-body')
  const prog = $('quiz-progress')
  if (!body || !prog) return
  prog.textContent = `共 ${QUIZ.length} 题 · 答对 ${quizCorrect.size}`
  body.innerHTML = ''
  const box = document.createElement('div')
  box.className = 'quiz-result'
  const big = document.createElement('div')
  big.className = 'big'
  big.textContent = quizCorrect.size === QUIZ.length ? '🏆 全部答对，走遍全域！' : `答对 ${quizCorrect.size} / ${QUIZ.length}`
  const tip = document.createElement('p')
  tip.style.cssText = 'opacity:.75;font-size:13px;'
  tip.textContent = quizCorrect.size === QUIZ.length ? '知识问答已通关。' : '答错的题目可重新挑战，解析已附在题后。'
  const again = document.createElement('button')
  again.style.cssText = 'margin-top:12px;background:#2b4a70;color:#e8eef7;border:none;border-radius:10px;padding:10px 18px;cursor:pointer;'
  again.textContent = '再答一轮'
  again.addEventListener('click', () => {
    quizIdx = 0
    renderQuiz()
  })
  box.appendChild(big)
  box.appendChild(tip)
  box.appendChild(again)
  body.appendChild(box)
}

function openQuiz() {
  quizIdx = 0
  renderQuiz()
  $('quiz-panel')?.classList.remove('hidden')
}
function closeQuiz() {
  $('quiz-panel')?.classList.add('hidden')
}

/** 称号与奖章：按景点 + 地标综合完成度分档 */
function rankTitle() {
  const sp = spotProgress()
  const lp = landmarkProgress()
  const total = sp.total + lp.total
  const done = sp.done + lp.done
  const pct = total ? Math.round((done / total) * 100) : 0
  if (pct >= 100) return { title: '走遍全域', badge: '🏆', pct }
  if (pct >= 70) return { title: '深度漫游者', badge: '🥇', pct }
  if (pct >= 40) return { title: '城市探索家', badge: '🥈', pct }
  if (pct >= 15) return { title: '初来乍到', badge: '🥉', pct }
  return { title: '启程旅人', badge: '🌱', pct }
}

/** 可打卡景点全集（完成度统计口径）；数据加载后刷新 */
let CHECKABLE_SPOTS: SpotConfig[] = []

function spotProgress() {
  const total = CHECKABLE_SPOTS.length
  const done = CHECKABLE_SPOTS.filter((s) => checked.has(s.id)).length
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0 }
}

function landmarkProgress() {
  const total = LANDMARKS.length
  const done = LANDMARKS.filter((l) => visited.has(l.id)).length
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0 }
}

/** 刷新景点完成度行、称号奖章与地标浏览计数（页签角标） */
function refreshProgress() {
  const sp = spotProgress()
  const spotBar = $('spot-progress')
  if (spotBar) spotBar.textContent = `已打卡 ${sp.done}/${sp.total} · ${sp.pct}%`
  const lp = landmarkProgress()
  const count = $('landmark-count')
  if (count) count.textContent = `${lp.done}/${lp.total}`
  const rank = rankTitle()
  const rankLine = $('rank-line')
  if (rankLine) rankLine.textContent = `${rank.badge} ${rank.title} · 综合 ${rank.pct}%`
}

/* ---------- 讲解字幕条：素材就位后与音频 ended/停止联动 ---------- */
function showCaption(text: string) {
  const bar = $('narration-caption')
  if (!bar) return
  bar.textContent = text
  bar.classList.remove('hidden')
}
function hideCaption() {
  const bar = $('narration-caption')
  if (bar) bar.classList.add('hidden')
}
audio.onNarrationEnd(hideCaption)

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
async function boot() {
  // 先异步加载业务数据（JSON 资产层，失败回退静态内置），再进入选角页
  const data = await loadData()
  SPOTS = data.spots
  LANDMARKS = data.landmarks
  QUIZ = data.quiz
  CHECKABLE_SPOTS = SPOTS.filter((s) => s.checkable)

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
  // 默认已选中第一位角色，进入按钮应立即可用
  $<HTMLButtonElement>('btn-enter').disabled = false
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
  const perf = world?.getPerformanceInfo()
  debugPanel.textContent =
    `keys: [${d.keys.join(',')}]\n` +
    `pos: ${d.x.toFixed(2)}, ${d.y.toFixed(2)}, ${d.z.toFixed(2)}\n` +
    `move: ${d.moveX.toFixed(2)}, ${d.moveZ.toFixed(2)}\n` +
    `yaw: ${d.yaw.toFixed(2)}  pitch: ${d.pitch.toFixed(2)}\n` +
    `push: ${d.pushCount}  ground: ${d.onGround}  view: ${d.view}  dist: ${d.camDistance.toFixed(1)}  lock: ${d.cameraLocked}\n` +
    `fps: ${fps}` +
    (perf
      ? `\ntier: ${perf.tierLabel}(${perf.tier})  dpr:${perf.dpr}  calls:${perf.calls}  tris:${perf.triangles}  geo:${perf.geometries}  tex:${perf.textures}`
      : '')
}

/* ---------- 小地图指引箭头（方向六） ---------- */
/** 场景内从玩家头顶指向所选点位的直线箭头；仅作方向指引，不做寻路 */
function showGuideTo(x: number, z: number) {
  if (!world || !player) return
  if (guideArrow) {
    world.scene.remove(guideArrow)
    guideArrow = null
  }
  const origin = player.group.position.clone().setY(player.group.position.y + 1.6)
  const target = new THREE.Vector3(x, world.getHeightAt(x, z) + 1.6, z)
  const dir = target.clone().sub(origin)
  const len = dir.length()
  if (len < 0.5) return
  dir.normalize()
  guideArrow = new THREE.ArrowHelper(dir, origin, Math.min(len, 40), 0xffd166, 1.6, 0.9)
  world.scene.add(guideArrow)
}

function clearGuideArrow() {
  if (guideArrow && world) world.scene.remove(guideArrow)
  guideArrow = null
  minimap?.clearTarget()
}

/* ---------- 进入游戏 ---------- */
function enterGame() {
  $('screen-select').classList.add('hidden')
  $('hud').classList.remove('hidden')
  $('hud-role').textContent = `当前人物：${selected.name}`

  const container = $('app')
  // 清理二次进入时残留的旧画布与标签层
  container.querySelectorAll('canvas').forEach((el) => el.remove())
  world = new World(container)

  SPOTS.forEach((spot) => {
    world!.addSpotMarker(spot)
    if (spot.type === 'sandtable') world!.buildSandtable(spot)
  })
  LANDMARKS.forEach((landmark) => world!.addLandmarkMarker(landmark))

  player = new Player(selected, (x, z) => world!.getHeightAt(x, z))
  // 出生在纵向道路中央开阔段，避免落在随机建筑/树木包围里被碰撞推住
  player.group.position.set(0, 0, 14)
  world.scene.add(player.group)

  // 2D 导览小地图：点击点位在场景内显示指向箭头
  minimap = new Minimap(SPOTS, LANDMARKS, (marker) => showGuideTo(marker.x, marker.z))

  syncCrosshair()
  ensureDebugPanel()

  overview = new OrbitControls(world.camera, world.renderer.domElement)
  overview.enabled = false
  overview.target.set(0, 0, 0)
  overview.maxPolarAngle = Math.PI / 2.1
  overview.minDistance = 15
  overview.maxDistance = 160

  renderSpotList()
  renderLandmarkList()
  setPanelTab(panelTab)
  bindCanvasPick()
  // 成就墙/外部链接带回：#focus=<id> 时进入场景后定位到对应景点/地标
  applyFocusHash()
  // 挂载静态 BGM 轨道；无授权素材时回退程序化氛围音
  audio.setBgmTrack(assetUrl(`${ASSET_DIRS.audio}/bgm.wav`))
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
  refreshProgress()
}

/* ---------- 信息面板 ---------- */
function showInfo(spot: SpotConfig) {
  $('info-title').textContent = spot.name
  $('info-meta').textContent = `${spot.category} · ${spot.type === 'sandtable' ? '城市沙盘' : '已接入实景子地图'}`
  $('info-desc').textContent = spot.desc
  showCaption(spot.desc)
  audio.playNarration(spot.id, 'audio' in spot ? (spot as { audio?: string }).audio : undefined)
  const img = $<HTMLImageElement>('info-img')
  if (spot.image) {
    img.src = spot.image
    img.style.display = 'block'
  } else {
    img.style.display = 'none'
  }
  infoActionTarget = spot
  infoActionLabel = spot.name
  const action = $<HTMLButtonElement>('info-action')
  action.textContent = spot.type === 'sandtable' ? '进入城市沙盘' : '进入实景子地图'
  action.classList.remove('hidden')
  $('info-panel').classList.remove('hidden')
  document.body.classList.add('info-open')
  if (spot.checkable && !checked.has(spot.id)) {
    checked.add(spot.id)
    recordTrail(spot.id)
    saveChecked(checked)
    document.querySelectorAll<HTMLElement>('#spot-ul li').forEach((li) => {
      if (li.dataset.spotId === spot.id) li.classList.add('checked')
    })
    refreshProgress()
  }
}

const LANDMARK_UI_COLORS: Record<string, string> = {
  山水景区: '#52d98a',
  城市地标: '#4ea1ff',
  人文古建: '#ffd166',
  红色工业: '#ff6b5a',
  文旅园区: '#ff9a55',
}

/** 新地标信息卡：有实景子地图的给入口，其余标注为主地图点位 */
function showLandmarkInfo(landmark: LandmarkConfig) {
  $('info-title').textContent = landmark.name
  const hasRealScene = Boolean(landmark.submap || landmark.spotId)
  $('info-meta').textContent =
    `${landmark.category}${landmark.badge ? ' · ' + landmark.badge : ''}` +
    (hasRealScene ? ' · 实景子地图' : '')
  $('info-desc').textContent = landmark.desc
  showCaption(landmark.desc)
  audio.playNarration(landmark.id, landmark.audio)
  const linked = landmark.spotId ? SPOTS.find((s) => s.id === landmark.spotId) : undefined
  const ownSubmap: SpotConfig | undefined = landmark.submap
    ? {
        id: landmark.id,
        name: landmark.name,
        category: landmark.category,
        type: 'spot',
        desc: landmark.desc,
        position: landmark.position,
        checkable: false,
        image: landmark.image,
        audio: landmark.audio,
        view: landmark.submap.view,
      }
    : undefined
  const image = landmark.image ?? linked?.image
  const img = $<HTMLImageElement>('info-img')
  if (image) {
    img.src = image
    img.style.display = 'block'
  } else {
    img.style.display = 'none'
  }
  const target = ownSubmap ?? linked ?? null
  infoActionTarget = target
  infoActionLabel = landmark.name
  const action = $<HTMLButtonElement>('info-action')
  if (target) {
    action.textContent = '进入实景子地图'
    action.classList.remove('hidden')
  } else {
    action.classList.add('hidden')
  }
  $('info-panel').classList.remove('hidden')
  document.body.classList.add('info-open')
  // 记入本地地标浏览图鉴（不联网、不设账号）
  if (!visited.has(landmark.id)) {
    visited.add(landmark.id)
    recordTrail(landmark.id)
    saveVisited(visited)
    document.querySelectorAll<HTMLElement>('#landmark-ul li').forEach((li) => {
      if (li.dataset.landmarkId === landmark.id) li.classList.add('visited')
    })
  }
  refreshProgress()
}

/** 地标图鉴：按分类筛选，点击后切俯瞰并飞到点位 */
function renderLandmarkList() {
  const ul = $('landmark-ul')
  ul.innerHTML = ''
  LANDMARKS.filter((l) => landmarkFilter === '全部' || l.category === landmarkFilter).forEach(
    (landmark) => {
      const li = document.createElement('li')
      li.dataset.landmarkId = landmark.id
      if (visited.has(landmark.id)) li.classList.add('visited')
      li.style.borderLeftColor = LANDMARK_UI_COLORS[landmark.category] ?? '#4ea1ff'
      li.innerHTML = `${landmark.name}<span class="tag">${landmark.badge ?? landmark.category}</span>`
      li.addEventListener('click', () => {
        setMode('overview')
        focusLandmark(landmark)
        showLandmarkInfo(landmark)
      })
      ul.appendChild(li)
    },
  )
  refreshProgress()
}

function setPanelTab(tab: 'spots' | 'landmarks') {
  panelTab = tab
  $('tab-spots').classList.toggle('active', tab === 'spots')
  $('tab-landmarks').classList.toggle('active', tab === 'landmarks')
  $('spot-pane').classList.toggle('hidden', tab !== 'spots')
  $('landmark-pane').classList.toggle('hidden', tab !== 'landmarks')
}

$('tab-spots').addEventListener('click', () => setPanelTab('spots'))
$('tab-landmarks').addEventListener('click', () => setPanelTab('landmarks'))

document.querySelectorAll<HTMLButtonElement>('#landmark-filters button').forEach((btn) => {
  btn.addEventListener('click', () => {
    landmarkFilter = btn.dataset.filter ?? '全部'
    document
      .querySelectorAll<HTMLButtonElement>('#landmark-filters button')
      .forEach((b) => b.classList.toggle('active', b === btn))
    renderLandmarkList()
  })
})

/** 定位到地标：与景点定位共用相机与 OrbitControls 目标 */
function focusLandmark(landmark: LandmarkConfig) {
  const [x, z] = landmark.position
  world?.flyTo(landmark.position)
  if (overview) {
    overview.target.set(x, world?.getHeightAt(x, z) ?? 0, z)
    overview.update()
  }
}

$('info-close').addEventListener('click', () => {
  $('info-panel').classList.add('hidden')
  document.body.classList.remove('info-open')
})
$('info-action').addEventListener('click', () => {
  if (!infoActionTarget) return
  $('info-panel').classList.add('hidden')
  document.body.classList.remove('info-open')
  enterSubMap(infoActionTarget, infoActionLabel)
})

/* ---------- 子地图：靠近地标进入 ---------- */
function markChecked(spot: SpotConfig) {
  if (spot.checkable && !checked.has(spot.id)) {
    checked.add(spot.id)
    recordTrail(spot.id)
    saveChecked(checked)
    document.querySelectorAll<HTMLElement>('#spot-ul li').forEach((li) => {
      if (li.dataset.spotId === spot.id) li.classList.add('checked')
    })
    refreshProgress()
  }
}

function enterSubMap(spot: SpotConfig, displayName = spot.name) {
  subSpot = spot
  enteredId = spot.id
  markChecked(spot)
  world?.showSubMap(spot)
  player?.setInputEnabled(false)
  audio.pauseBgm()
  showCaption(spot.desc)
  audio.playNarration(spot.id, 'audio' in spot ? (spot as { audio?: string }).audio : undefined)
  $('submap-title').textContent = displayName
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
  clearGuideArrow()
}

function exitSubMap() {
  if (!subSpot || !player) return
  world?.hideSubMap()
  audio.resumeBgm()
  audio.stopNarration()
  player?.setInputEnabled(true)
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
  nearbySpot = null
  $<HTMLElement>('near-prompt').classList.add('hidden')
  $('submap').classList.add('hidden')
  document.body.classList.remove('submap-open')
  syncCrosshair()
}

/** 漫游中检测玩家是否靠近可进入景点：只显示提示，不自动进入/打卡 */
function checkNearSpot() {
  if (!player || subSpot) return
  const px = player.group.position.x
  const pz = player.group.position.z
  let found: SpotConfig | null = null
  for (const spot of SPOTS) {
    if (!spot.checkable) continue
    const [x, z] = spot.position
    const dx = px - x
    const dz = pz - z
    // 沙盘体量大、碰撞外沿远，触发半径单独放宽
    const radius = spot.type === 'sandtable' ? 18 : TRIGGER_RADIUS
    if (dx * dx + dz * dz < radius * radius) {
      found = spot
      break
    }
  }
  const prompt = $<HTMLElement>('near-prompt')
  if (found) {
    nearbySpot = found
    prompt.innerHTML = `前方是 <b>${found.name}</b> · 按 <b>E</b> 进入游览`
    prompt.classList.remove('hidden')
  } else {
    nearbySpot = null
    prompt.classList.add('hidden')
    // 离开所有点位半径后清除触发标记，允许下次再进入
    enteredId = null
  }
}

/** 玩家在景点附近主动按 E 才进入子地图并打卡 */
function tryEnterNearbySpot() {
  if (!nearbySpot || subSpot || !player) return
  const spot = nearbySpot
  if (enteredId === spot.id) return
  enterSubMap(spot)
  $<HTMLElement>('near-prompt').classList.add('hidden')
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
      const landmarkId = hits[0].object.userData.landmarkId as string | undefined
      if (landmarkId) {
        const landmark = LANDMARKS.find((l) => l.id === landmarkId)
        if (landmark) {
          setMode('overview')
          focusLandmark(landmark)
          showLandmarkInfo(landmark)
        }
        return
      }
      const id = hits[0].object.userData.spotId as string
      const spot = SPOTS.find((s) => s.id === id)
      if (spot) showInfo(spot)
    }
  })
}

/* ---------- 视角切换 ---------- */
/** 屏幕中心准星只在第一人称显示：第三人称时它会叠在角色后背上 */
function syncCrosshair() {
  const domCross = document.getElementById('crosshair')
  if (!domCross) return
  const firstPerson = player?.getView() === 'first'
  domCross.style.display = mode === 'roam' && firstPerson ? 'block' : 'none'
}

function setMode(next: 'roam' | 'overview') {
  mode = next
  overview!.enabled = next === 'overview'
  $('btn-view').textContent = mode === 'roam' ? '切换俯瞰' : '切换漫游'
  // 俯瞰模式隐藏地面方向箭头与屏幕中心准心
  player?.setOverviewHidden(next === 'overview')
  syncCrosshair()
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

/** 解析 #focus=<id>：定位到对应景点或地标并展开信息面板 */
function applyFocusHash() {
  const hash = location.hash
  if (!hash.startsWith('#focus=')) return
  const id = decodeURIComponent(hash.slice('#focus='.length))
  if (!id) return
  const spot = SPOTS.find((s) => s.id === id)
  if (spot) {
    setMode('overview')
    focusSpot(spot)
    showInfo(spot)
    return
  }
  const landmark = LANDMARKS.find((l) => l.id === id)
  if (landmark) showLandmarkInfo(landmark)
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
  btnCamera.textContent = v === 'first' ? '第一人称' : '后背视角'
  syncCrosshair()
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
  if (e.repeat) return
  if (e.code === 'KeyV') { e.preventDefault(); toggleCamera() }
  else if (e.code === 'KeyT') cycleTime()
  else if (e.code === 'KeyN') toggleWeather()
  else if (e.code === 'KeyL') toggleLock()
  else if (e.code === 'KeyE') { e.preventDefault(); tryEnterNearbySpot() }
})

/* ---------- 打卡记录导出 / 导入（本地 JSON，不联网） ---------- */
function exportCheckins() {
  const payload = {
    app: APP_ID,
    version: APP_VERSION,
    exportedAt: new Date().toISOString(),
    checked: [...checked],
    visited: [...visited],
    trail,
    quiz: [...quizCorrect],
  }
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = EXPORT_FILES.checkinJson
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

/** 圆角矩形路径（兼容不原生支持 roundRect 的浏览器） */
function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/** 按首次记录时间升序返回已打卡/浏览足迹（id, 名称, 时间戳） */
function trailEntries(): { id: string; name: string; at: number }[] {
  const names = new Map<string, string>()
  SPOTS.forEach((s) => names.set(s.id, s.name))
  LANDMARKS.forEach((l) => names.set(l.id, l.name))
  return [...checked, ...visited]
    .filter((id) => trail[id] && names.has(id))
    .map((id) => ({ id, name: names.get(id)!, at: trail[id] }))
    .sort((a, b) => a.at - b.at)
}

/** 本地生成足迹纪念卡 PNG：纯前端 Canvas 绘图，不联网、不托管图片；支持三套模板与轨迹图 */
function exportMemoryCard() {
  // 模板选择弹窗：三选一点确认生成；未选择/取消则回退默认夜间模板（原固定模板）
  const chosen = askCardTemplate()
  chosen.then((tpl) => renderMemoryCard(tpl))
}

/** 模板选择弹窗：返回所选模板；取消时回退夜间模板 */
function askCardTemplate(): Promise<CardTemplate> {
  return new Promise((resolve) => {
    const mask = document.createElement('div')
    mask.style.cssText =
      'position:fixed;inset:0;z-index:9000;background:rgba(6,12,22,.7);display:flex;align-items:center;justify-content:center;padding:20px;'
    const panel = document.createElement('div')
    panel.style.cssText =
      'background:#1c2c42;border:1px solid rgba(78,161,255,.3);border-radius:16px;padding:20px;max-width:420px;width:100%;'
    panel.innerHTML = '<h3 style="color:#e8eef7;font-size:18px;margin-bottom:14px;">选择纪念卡模板</h3>'
    const row = document.createElement('div')
    row.style.cssText = 'display:flex;gap:12px;flex-wrap:wrap;justify-content:center;'
    CARD_TEMPLATES.forEach((tpl) => {
      const btn = document.createElement('button')
      btn.style.cssText = `flex:1;min-width:104px;border:1px solid rgba(78,161,255,.35);border-radius:12px;padding:0;overflow:hidden;cursor:pointer;background:transparent;`
      btn.innerHTML = `
        <div style="height:72px;background:linear-gradient(180deg,${tpl.bgTop},${tpl.bgBottom});"></div>
        <div style="padding:8px;color:${tpl.text};font-size:14px;">${tpl.label}</div>`
      btn.addEventListener('click', () => {
        cleanup()
        resolve(tpl)
      })
      row.appendChild(btn)
    })
    panel.appendChild(row)
    const cancel = document.createElement('button')
    cancel.textContent = '取消（默认模板）'
    cancel.style.cssText = 'margin-top:14px;width:100%;padding:10px;border:1px solid rgba(255,255,255,.2);border-radius:10px;background:transparent;color:#cdd9e8;cursor:pointer;'
    cancel.addEventListener('click', () => {
      cleanup()
      resolve(CARD_TEMPLATES.find((t) => t.id === 'night')!)
    })
    panel.appendChild(cancel)
    mask.appendChild(panel)
    document.body.appendChild(mask)
    function cleanup() {
      mask.remove()
    }
  })
}

/** 按所选模板渲染纪念卡并下载 */
function renderMemoryCard(tpl: CardTemplate) {
  const W = 750
  const H = 1000
  const cv = document.createElement('canvas')
  cv.width = W
  cv.height = H
  const ctx = cv.getContext('2d')
  if (!ctx) return

  const sp = spotProgress()
  const lp = landmarkProgress()
  const rank = rankTitle()
  const trail = trailEntries()

  // 背景渐变（按模板）
  const bg = ctx.createLinearGradient(0, 0, 0, H)
  bg.addColorStop(0, tpl.bgTop)
  bg.addColorStop(1, tpl.bgBottom)
  ctx.fillStyle = bg
  ctx.fillRect(0, 0, W, H)

  const pad = 56
  const now = new Date()
  const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
    now.getDate(),
  ).padStart(2, '0')}`

  // 标题与日期
  ctx.textAlign = 'center'
  ctx.fillStyle = tpl.text
  ctx.font = 'bold 46px "Microsoft YaHei", sans-serif'
  ctx.fillText('云游天下', W / 2, 128)
  ctx.fillStyle = tpl.subText
  ctx.font = '24px "Microsoft YaHei", sans-serif'
  ctx.fillText('足迹纪念卡', W / 2, 170)
  ctx.fillStyle = tpl.accent
  ctx.font = '18px "Microsoft YaHei", sans-serif'
  ctx.fillText(`${rank.badge} ${rank.title}`, W / 2, 200)
  ctx.fillStyle = tpl.subText
  ctx.font = '18px "Microsoft YaHei", sans-serif'
  ctx.fillText(dateStr, W / 2, 226)

  // 完成度进度条
  const barX = pad
  const barW = W - pad * 2
  const drawBar = (y: number, label: string, done: number, total: number, pct: number, color: string) => {
    ctx.textAlign = 'left'
    ctx.fillStyle = tpl.text
    ctx.font = '20px "Microsoft YaHei", sans-serif'
    ctx.fillText(label, barX, y)
    ctx.textAlign = 'right'
    ctx.fillStyle = tpl.subText
    ctx.font = '18px "Microsoft YaHei", sans-serif'
    ctx.fillText(`${done}/${total} · ${pct}%`, barX + barW, y)
    const by = y + 14
    ctx.fillStyle = 'rgba(0,0,0,.25)'
    roundRectPath(ctx, barX, by, barW, 14, 7)
    ctx.fill()
    if (pct > 0) {
      ctx.fillStyle = color
      roundRectPath(ctx, barX, by, Math.max(14, (barW * pct) / 100), 14, 7)
      ctx.fill()
    }
  }
  drawBar(268, '景点打卡', sp.done, sp.total, sp.pct, '#52d98a')
  drawBar(340, '地标浏览', lp.done, lp.total, lp.pct, '#4ea1ff')

  // 足迹轨迹图：按时间顺序把点位连成线
  const pointMap = new Map<string, CardPoint>()
  SPOTS.forEach((s) => pointMap.set(s.id, { id: s.id, name: s.name, x: s.position[0], z: s.position[1] }))
  LANDMARKS.forEach((l) => pointMap.set(l.id, { id: l.id, name: l.name, x: l.position[0], z: l.position[1] }))
  const trailPoints = trail.map((t) => pointMap.get(t.id)).filter((p): p is CardPoint => Boolean(p))
  const mapRect = { x: pad, y: 376, w: barW, h: 250 }
  ctx.textAlign = 'left'
  ctx.fillStyle = tpl.text
  ctx.font = 'bold 22px "Microsoft YaHei", sans-serif'
  ctx.fillText('足迹轨迹', pad, mapRect.y - 12)
  drawTrailMap(ctx, trailPoints, { ...mapRect, y: mapRect.y + 4 }, tpl.accent, tpl.trail)

  // 足迹时间线（按首次记录时间升序）
  let y = mapRect.y + mapRect.h + 40
  ctx.textAlign = 'left'
  ctx.fillStyle = tpl.text
  ctx.font = 'bold 22px "Microsoft YaHei", sans-serif'
  ctx.fillText('游览足迹', pad, y)
  y += 34
  if (trail.length === 0) {
    ctx.fillStyle = tpl.subText
    ctx.font = '18px "Microsoft YaHei", sans-serif'
    ctx.fillText('暂无记录，先去逛逛吧', pad, y)
  } else {
    const shown = trail.slice(0, 6)
    ctx.fillStyle = tpl.text
    shown.forEach((t) => {
      const d = new Date(t.at)
      const ds = `${d.getMonth() + 1}/${d.getDate()}`
      ctx.fillStyle = tpl.subText
      ctx.font = '15px "Microsoft YaHei", sans-serif'
      ctx.fillText(ds, pad, y)
      ctx.fillStyle = tpl.text
      ctx.font = '18px "Microsoft YaHei", sans-serif'
      ctx.fillText(t.name, pad + 56, y)
      y += 30
    })
    if (trail.length > shown.length) {
      ctx.fillStyle = tpl.subText
      ctx.font = '17px "Microsoft YaHei", sans-serif'
      ctx.fillText(`……等 ${trail.length} 处`, pad, y)
      y += 30
    }
  }

  // 底部统计文案
  ctx.textAlign = 'center'
  ctx.fillStyle = tpl.accent
  ctx.font = 'bold 20px "Microsoft YaHei", sans-serif'
  ctx.fillText(`打卡 ${sp.done} 个景点 · 浏览 ${lp.done} 个地标`, W / 2, H - 96)
  // 底部署名
  ctx.fillStyle = tpl.subText
  ctx.font = '16px "Microsoft YaHei", sans-serif'
  ctx.fillText('本地生成 · 云游天下', W / 2, H - 56)

  cv.toBlob((blob) => {
    if (!blob) return
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${EXPORT_FILES.cardPrefix}-${dateStr}.png`
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }, 'image/png')
}

function importCheckins(file: File) {
  const reader = new FileReader()
  reader.onload = () => {
    try {
      const data = JSON.parse(String(reader.result)) as
        | { checked?: unknown; visited?: unknown }
        | unknown[]
      const list: unknown = Array.isArray(data) ? data : (data as { checked?: unknown }).checked
      if (!Array.isArray(list)) throw new Error('格式不符')
      const spotIds = new Set(SPOTS.map((s) => s.id))
      const landmarkIds = new Set(LANDMARKS.map((l) => l.id))
      const knownIds = new Set([...spotIds, ...landmarkIds])
      const ids = list.filter((x): x is string => typeof x === 'string' && knownIds.has(x))
      checked = new Set(ids)
      saveChecked(checked)
      // 旧版导出无 visited 字段：缺省时地标浏览集合清空，不报错
      const vlist: unknown = Array.isArray(data) ? [] : (data as { visited?: unknown }).visited
      const vids = (Array.isArray(vlist) ? vlist : []).filter(
        (x): x is string => typeof x === 'string' && landmarkIds.has(x),
      )
      visited = new Set(vids)
      saveVisited(visited)
      // 旧记录无时间线：为缺失的 id 补导入时刻，保留已有首次时间不覆盖
      const now = Date.now()
      const importedTrail = (data as { trail?: Record<string, number> }).trail
      if (importedTrail && typeof importedTrail === 'object') {
        for (const [id, at] of Object.entries(importedTrail)) {
          if (knownIds.has(id) && typeof at === 'number' && !trail[id]) trail[id] = at
        }
      }
      for (const id of ids) if (!trail[id]) trail[id] = now
      for (const id of vids) if (!trail[id]) trail[id] = now
      saveTrail(trail)
      const qlist = (data as { quiz?: unknown }).quiz
      if (Array.isArray(qlist)) {
        const qids = new Set(QUIZ.map((q) => q.id))
        qlist.filter((x): x is string => typeof x === 'string' && qids.has(x)).forEach((x) => quizCorrect.add(x))
        saveQuizCorrect(quizCorrect)
      }
      renderSpotList()
      renderLandmarkList()
      window.alert(`已导入 ${ids.length} 个打卡、${vids.length} 个地标浏览记录`)
    } catch {
      window.alert('导入失败：文件不是有效的打卡记录 JSON')
    }
  }
  reader.readAsText(file)
}

$('btn-quiz').addEventListener('click', openQuiz)
$('quiz-close').addEventListener('click', closeQuiz)
$('btn-export-check').addEventListener('click', exportCheckins)
$('btn-export-card').addEventListener('click', exportMemoryCard)
$('btn-achievements').addEventListener('click', () => {
  location.href = './achievements.html'
})
const checkFileInput = $<HTMLInputElement>('check-file-input')
$('btn-import-check').addEventListener('click', () => checkFileInput.click())
checkFileInput.addEventListener('change', () => {
  const f = checkFileInput.files?.[0]
  if (f) importCheckins(f)
  checkFileInput.value = ''
})

/* ---------- 返回选角 ---------- */
$('btn-back').addEventListener('click', () => {
  cancelAnimationFrame(raf)
  cursorHidden = false
  document.body.style.cursor = ''
  // 若处于子地图，先释放瓦片渲染器并恢复主场景可见性，避免瓦片 GPU 资源泄漏
  if (subSpot) world?.hideSubMap()
  audio.resumeBgm()
  audio.stopNarration()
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
  // 小地图跟随玩家位置；指引箭头持续指向所选点位
  if (player && minimap) {
    minimap.update(player.group.position.x, player.group.position.z, player.heading)
  }
  if (guideArrow && player) {
    const origin = player.group.position.clone().setY(player.group.position.y + 1.6)
    guideArrow.position.copy(origin)
  }
  updateDebugPanel()
  world.update(dt)

  // FPS 统计：按秒窗口刷新
  fpsFrames += 1
  fpsTime += dt
  if (fpsTime >= 0.5) {
    fps = Math.round(fpsFrames / fpsTime)
    fpsFrames = 0
    fpsTime = 0
  }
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
  $('final-notice').classList.add('hidden')
  $('screen-nogl').classList.remove('hidden')
} else {
  void boot()
}
