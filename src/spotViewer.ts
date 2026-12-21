/**
 * 独立 3D 查看页（spot.html）。
 *
 * 与主场景解耦的整页 Three.js 场景：
 * - 按 URL ?id=xxx 定位景点 / 地标；
 * - 自由环绕：OrbitControls 拖拽环绕、俯仰、滚轮 / 双指缩放；
 * - 照片以场景内 3D 展板（平板 + 支架）呈现，不再用 DOM 平铺卡片；
 * - 加载对应 GLB 模型与 3D Tiles 实景瓦片；
 * - 自动播讲解音频，素材缺失 / 失败回退提示音；离开页面停止释放。
 *
 * 回退：GLB / 瓦片任一加载失败均保留占位或展板，不白屏；页面卸载时停止讲解。
 */
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { TilesRenderer } from '3d-tiles-renderer/three'
import { loadData, type DataBundle } from './data/loader'
import { assetUrl, ASSET_DIRS } from './config/assets'
import { loadGltfWithFallback, normalizeToHeight } from './scene/modelLoader'
import { audio } from './audio/audioManager'
import { SCENE_SETTINGS } from './config/sceneSettings'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

interface TargetView {
  camera: [number, number, number]
  target: [number, number, number]
  yaw?: number
  modelHeight?: number
  keepModel?: boolean
}

interface ResolvedTarget {
  kind: 'spot' | 'landmark'
  id: string
  name: string
  category: string
  desc: string
  image?: string
  audio?: string
  /** 全景图 / 全景瓦片地址（预留接入位；当前无素材，按 3D 模型 / 展板呈现） */
  panorama?: string
  view?: TargetView
  /** 模型 / 瓦片实际使用的资源 id（地标可回退到关联景点） */
  modelId: string
  tilesId: string
}

function resolveTarget(data: DataBundle, id: string): ResolvedTarget | null {
  const spot = data.spots.find((s) => s.id === id)
  if (spot) {
    return {
      kind: 'spot',
      id: spot.id,
      name: spot.name,
      category: spot.category,
      desc: spot.desc,
      image: spot.image,
      audio: spot.audio,
      panorama: spot.panorama,
      view: spot.view as TargetView | undefined,
      modelId: spot.id,
      tilesId: spot.id,
    }
  }
  const landmark = data.landmarks.find((l) => l.id === id)
  if (landmark) {
    return {
      kind: 'landmark',
      id: landmark.id,
      name: landmark.name,
      category: landmark.category,
      desc: landmark.desc,
      image: landmark.image,
      audio: landmark.audio,
      panorama: landmark.panorama,
      view: landmark.submap?.view as TargetView | undefined,
      modelId: landmark.id,
      // 自身无实景瓦片时，回退到关联景点的瓦片
      tilesId: landmark.spotId ?? landmark.id,
    }
  }
  return null
}

/** 场景内照片展板：平板 + 边框 + 两根支架，立于模型侧前方 */
function buildPhotoBoard(image: string, position: THREE.Vector3, yaw: number): THREE.Group {
  const board = new THREE.Group()
  const tex = new THREE.TextureLoader().load(image, undefined, undefined, () => {
    /* 图片加载失败：保留空展板框架 */
  })
  const frame = new THREE.Mesh(
    new THREE.BoxGeometry(6.4, 3.9, 0.15),
    new THREE.MeshStandardMaterial({ color: 0x2a3242, roughness: 0.8 }),
  )
  frame.position.set(0, 3.2, 0)
  const pic = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 3.5),
    new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 }),
  )
  pic.position.set(0, 3.2, 0.09)
  const legMat = new THREE.MeshStandardMaterial({ color: 0x556274 })
  const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 2.4, 6), legMat)
  legL.position.set(-2.6, 1.2, 0)
  const legR = legL.clone()
  legR.position.x = 2.6
  board.add(frame, pic, legL, legR)
  board.position.copy(position)
  board.rotation.y = yaw
  return board
}

function makePlaceholder(category: string): THREE.Group {
  const ph = new THREE.Group()
  const std = (color: number) => new THREE.MeshStandardMaterial({ color, roughness: 0.9 })
  if (category === '山水景区') {
    const m1 = new THREE.Mesh(new THREE.ConeGeometry(3, 5.5, 7), std(0x5e7d54))
    m1.position.set(-1.5, 2.75, -1)
    const m2 = new THREE.Mesh(new THREE.ConeGeometry(2.2, 4, 7), std(0x6d8a5e))
    m2.position.set(2, 2, -1.5)
    ph.add(m1, m2)
  } else if (category === '城市公园') {
    const lake = new THREE.Mesh(
      new THREE.CircleGeometry(2.6, 24),
      new THREE.MeshStandardMaterial({ color: 0x4ea1ff, roughness: 0.4, transparent: true, opacity: 0.85 }),
    )
    lake.rotation.x = -Math.PI / 2
    lake.position.y = 0.03
    const isl = new THREE.Mesh(new THREE.ConeGeometry(0.8, 1.4, 6), std(0x3f7d4a))
    isl.position.y = 0.7
    ph.add(lake, isl)
  } else {
    const mm = std(0xb9c6d6)
    for (let i = 0; i < 10; i++) {
      const h = 0.5 + ((i * 37) % 10) / 10 * 1.6
      const b = new THREE.Mesh(new THREE.BoxGeometry(1, h, 1), mm)
      b.position.set(-3 + ((i * 53) % 10) / 10 * 6, h / 2, -2 + ((i * 71) % 10) / 10 * 4)
      ph.add(b)
    }
  }
  ph.traverse((o) => {
    const m = o as THREE.Mesh
    if (m.isMesh) {
      m.castShadow = true
      m.receiveShadow = true
    }
  })
  return ph
}

async function main() {
  const params = new URLSearchParams(location.search)
  const id = params.get('id') || ''

  const data = await loadData()
  const target = id ? resolveTarget(data, id) : null

  if (!target) {
    $('loading').classList.add('hidden')
    $('error-box').style.display = 'flex'
    return
  }

  // 填充覆盖层文案
  $('spot-title').textContent = target.name
  $('spot-cat').textContent = target.category
  $('spot-desc').textContent = target.desc
  document.title = `${target.name} · 云游天下`

  // ---------- 渲染器 / 场景 / 相机 ----------
  const app = $('app')
  const renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, SCENE_SETTINGS.render.maxPixelRatio))
  renderer.setSize(app.clientWidth, app.clientHeight)
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  app.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  scene.background = new THREE.Color(0x0e1726)
  scene.fog = new THREE.Fog(0x0e1726, 40, 120)

  const camera = new THREE.PerspectiveCamera(50, app.clientWidth / app.clientHeight, 0.1, 400)
  const initCam = target.view?.camera ?? [3, 7, 16]
  const initTarget = target.view?.target ?? [0, 2.4, 0]
  const homePos = new THREE.Vector3(initCam[0], initCam[1], initCam[2])
  const homeTarget = new THREE.Vector3(initTarget[0], initTarget[1], initTarget[2])
  // 开场从远处抬高机位平滑推近到目标机位；推近期间禁用环绕，结束后交还用户
  const homeDir = homePos.clone().sub(homeTarget)
  const farPos = homeTarget.clone().add(homeDir.multiplyScalar(1.7)).setY(homePos.y * 1.5)
  camera.position.copy(farPos)

  // 灯光
  scene.add(new THREE.AmbientLight(0xffffff, 0.7))
  scene.add(new THREE.HemisphereLight(0xbfd9ff, 0x3a5a3a, 0.5))
  const sun = new THREE.DirectionalLight(0xfff2dd, 1.1)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.camera.left = -30
  sun.shadow.camera.right = 30
  sun.shadow.camera.top = 30
  sun.shadow.camera.bottom = -30
  scene.add(sun)

  // 圆形地面
  const ground = new THREE.Mesh(
    new THREE.CircleGeometry(19, 40),
    new THREE.MeshStandardMaterial({ color: 0x3d5a44, roughness: 1 }),
  )
  ground.rotation.x = -Math.PI / 2
  ground.receiveShadow = true
  scene.add(ground)

  // ---------- 环绕控制器 ----------
  const controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.target.copy(homeTarget)
  controls.minDistance = SCENE_SETTINGS.camera.minDistance
  controls.maxDistance = SCENE_SETTINGS.camera.maxDistance
  controls.maxPolarAngle = Math.PI / 2.05
  controls.enabled = false
  controls.update()

  // ---------- 模型 ----------
  const modelGroup = new THREE.Group()
  scene.add(modelGroup)
  const placeholder = makePlaceholder(target.category)
  modelGroup.add(placeholder)

  const rawModelUrl = `${ASSET_DIRS.landmarkModels}/${target.modelId}.glb`

  const hideLoading = () => {
    $('loading').classList.add('hidden')
  }

  loadGltfWithFallback(
    rawModelUrl,
    (root) => {
      modelGroup.remove(placeholder)
      const lift = target.view?.modelHeight ?? 0
      normalizeToHeight(root, 6, lift)
      root.traverse((o) => {
        const m = o as THREE.Mesh
        if (m.isMesh) {
          m.castShadow = true
          m.receiveShadow = true
        }
      })
      modelGroup.add(root)
      hideLoading()
    },
    () => {
      // GLB 失败：保留占位，展板兜底
      hideLoading()
    },
  )

  // ---------- 3D Tiles 实景瓦片 ----------
  let tilesRenderer: TilesRenderer | null = null
  try {
    const tiles = new TilesRenderer(assetUrl(`${ASSET_DIRS.tiles}/${target.tilesId}/tileset.json`))
    tilesRenderer = tiles
    const yaw = new THREE.Group()
    yaw.add(tiles.group)
    yaw.rotation.y = target.view?.yaw ?? -0.35
    scene.add(yaw)
    tiles.setCamera(camera)
    tiles.setResolutionFromRenderer(camera, renderer)
    tiles.addEventListener('load-model', () => {
      hideLoading()
    })
    tiles.addEventListener('load-error', (e: { error?: Error }) => {
      console.warn('[tiles] load-error', target.tilesId, e?.error?.message ?? '')
      hideLoading()
    })
  } catch (err) {
    console.warn('[tiles] init failed:', target.tilesId, err)
    hideLoading()
  }

  // ---------- 照片展板（3D 场景内，非 DOM 卡片） ----------
  if (target.image) {
    const board = buildPhotoBoard(target.image, new THREE.Vector3(-7.5, 0, 1.5), 0.55)
    scene.add(board)
  }

  // ---------- 讲解音频 ----------
  const playNarration = () => {
    audio.unlock()
    audio.playNarration(target.id, target.audio, target.desc)
  }
  playNarration()
  $('btn-replay').addEventListener('click', playNarration)

  // ---------- 自适应 ----------
  const onResize = () => {
    const w = app.clientWidth
    const h = app.clientHeight
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    renderer.setSize(w, h)
    tilesRenderer?.setResolutionFromRenderer(camera, renderer)
  }
  window.addEventListener('resize', onResize)

  // ---------- 渲染循环 ----------
  const clock = new THREE.Clock()
  let raf = 0
  // 开场推近：t 0→1，缓出曲线从远处滑入目标机位
  const approachDuration = SCENE_SETTINGS.camera.approachDuration
  let approachT = 0
  let approaching = true
  const easeOutCubic = (x: number) => 1 - Math.pow(1 - x, 3)
  const animate = () => {
    raf = requestAnimationFrame(animate)
    const dt = clock.getDelta()
    if (approaching) {
      approachT += dt / approachDuration
      const k = easeOutCubic(Math.min(approachT, 1))
      camera.position.lerpVectors(farPos, homePos, k)
      if (approachT >= 1) {
        approaching = false
        controls.enabled = true
        controls.update()
      }
    }
    tilesRenderer?.update()
    controls.update()
    renderer.render(scene, camera)
  }
  animate()

  // 离开页面：停止讲解并释放瓦片 / 渲染器
  const cleanup = () => {
    cancelAnimationFrame(raf)
    window.removeEventListener('resize', onResize)
    audio.stopNarration()
    tilesRenderer?.dispose()
    renderer.dispose()
  }
  window.addEventListener('pagehide', cleanup)
  window.addEventListener('beforeunload', cleanup)
}

main().catch((err) => {
  console.error(err)
  $('loading').classList.add('hidden')
  $('error-box').style.display = 'flex'
  $('error-desc').textContent = '页面初始化失败，请返回后重试。'
})
