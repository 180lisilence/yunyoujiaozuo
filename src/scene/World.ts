import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { TilesRenderer } from '3d-tiles-renderer/three'
import { SPOTS, type SpotConfig } from '../data/spots'
import { LANDMARKS, type LandmarkCategory, type LandmarkConfig } from '../data/landmarks'
import { modelUrl, assetUrl, ASSET_DIRS } from '../config/assets'
import { detectProfile, type TierProfile } from '../config/deviceTier'
import { grassTexture, roadTexture, wallTexture, waterTexture } from '../textures/TextureFactory'
import { heightAt } from './terrain'
import type { Obstacle } from '../character/Player'

const GROUND_SIZE = 220
const BOUND = 100
/** 演示用一昼夜时长（秒） */
const DAY_LENGTH = 120

/** 地标分类色：山水青绿 / 城市蓝 / 人文金 / 红色工业红 / 文旅橙 */
const LANDMARK_COLORS: Record<LandmarkCategory, number> = {
  山水景区: 0x52d98a,
  城市地标: 0x4ea1ff,
  人文古建: 0xffd166,
  红色工业: 0xff6b5a,
  文旅园区: 0xff9a55,
}
const LANDMARK_CSS: Record<LandmarkCategory, string> = {
  山水景区: '#52d98a',
  城市地标: '#4ea1ff',
  人文古建: '#ffd166',
  红色工业: '#ff6b5a',
  文旅园区: '#ff9a55',
}

/** 远距离保留名称的核心地标；其余标签只在走近后出现，避免全域视图文字堆叠 */
const MAJOR_LANDMARK_IDS = new Set([
  'datongma',
  'renminjinianta',
  'guangbodianshita',
  'kuafuzhuri',
  'jiaozuomuseum',
  'taijisports',
  'nanshuibeidiao',
  'senlindongwuyuan',
  'fenglinxia',
  'qinglongxia',
  'chenjiagou',
  'jiayingguan',
  'rongrongsi',
  'yueshansi',
  'xidajing',
  'hanyulingyuan',
  'laojiamogou',
  'yidoushuicun',
  'huaifukonglong',
  'chengxiang',
  'mixue',
  'qixian',
])
/** 已提供精细 GLB / 3D Tiles 的点位 id */
const LANDMARK_GLBS = new Set([
  'filmcity',
  'jiaozuostation',
  'longyuanhu',
  'fengshanzhen',
  'yuntaishan',
  'qingtianhe',
  'shennongshan',
  'dashahe',
  'city-sandtable',
  'fenglinxia',
  'qinglongxia',
  'chenjiagou',
  'jiayingguan',
  'xidajing',
])

export type WeatherKind = 'clear' | 'fog'

export class World {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera

  private container: HTMLElement
  private markers = new Map<string, THREE.Group>()
  private pickables: THREE.Object3D[] = []
  /** 地标图层：标记组 + 需要按距离控制显隐的文字标签 */
  private landmarkMarkers: { group: THREE.Group; label: THREE.Sprite; major: boolean }[] = []
  private labelTick = 0
  private obstacles: Obstacle[] = []
  private waters: {
    mesh: THREE.Mesh
    geo: THREE.PlaneGeometry
    base: Float32Array
    phase: number
    tex: THREE.CanvasTexture
    texSpeed: number
  }[] = []
  /** 参与相机遮挡检测的静态网格（建筑、树干树冠、沙盘展台） */
  private occluders: THREE.Mesh[] = []
  /** 已落建筑的包围半宽/半深，供树木与新建筑避让 */
  private buildings: { x: number; z: number; halfW: number; halfD: number }[] = []
  /** 路网中心线：纵向（x 固定）与横向（z 固定），供建筑/树木/行人避让 */
  private roadV = [0, -30, 30, -60, 60]
  private roadH = [0, -30, 30, -60, 60]
  /** 走动行人 */
  private pedestrians: {
    group: THREE.Group
    legL: THREE.Mesh
    legR: THREE.Mesh
    armL: THREE.Mesh
    armR: THREE.Mesh
    speed: number
    targetX: number
    targetZ: number
    phase: number
  }[] = []
  /** 子地图三维占位场景；进入时隐藏主场景物件，退出后恢复 */
  private subGroup: THREE.Group | null = null
  /** 子地图 3D Tiles 渲染器（斜视摄影/实景瓦片入口） */
  private tilesRenderer: TilesRenderer | null = null
  /** 3D Tiles 根组：支持左右拖动旋转查看 */
  private tilesRoot: THREE.Group | null = null
  private subDragId: number | null = null
  private subDragX = 0
  private subYawStart = 0
  private savedVisibility: [THREE.Object3D, boolean][] = []
  /** 地标 GLB 加载器与缓存（共享源场景，挂载时克隆） */
  private landmarkLoader = new GLTFLoader()
  private landmarkCache = new Map<string, THREE.Group>()
  /** 当前设备档位配置（DPR / 抗锯齿 / 阴影） */
  private profile: TierProfile

  private ambient!: THREE.AmbientLight
  private hemi!: THREE.HemisphereLight
  private sun!: THREE.DirectionalLight
  /** 一天中的时刻：0=午夜，0.25=日出，0.5=正午，0.75=日落 */
  timeOfDay = 0.32
  weather: WeatherKind = 'clear'
  private autoCycle = true
  /** 水面波纹累计时间 */
  private waterTime = 0

  constructor(container: HTMLElement) {
    this.container = container

    this.profile = detectProfile()
    this.renderer = new THREE.WebGLRenderer({
      antialias: this.profile.antialias,
      powerPreference: 'high-performance',
    })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, this.profile.maxDpr))
    this.renderer.setSize(container.clientWidth, container.clientHeight)
    this.renderer.shadowMap.enabled = this.profile.shadows
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    container.appendChild(this.renderer.domElement)
    this.bindSubmapDrag()

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0x0e1726)
    this.scene.fog = new THREE.Fog(0x0e1726, 80, 220)

    this.camera = new THREE.PerspectiveCamera(
      55,
      container.clientWidth / container.clientHeight,
      0.1,
      500,
    )
    this.camera.position.set(0, 28, 42)
    // 相机加入场景图：第一人称手臂作为相机子节点才能被遍历渲染
    this.scene.add(this.camera)

    this.setupLights()
    this.buildGround()
    this.buildRoads()
    this.buildCityBlocks()
    this.buildTrees()
    this.buildWater()
    this.buildLandmarks()
    this.buildPedestrians()
  }

  private setupLights() {
    this.ambient = new THREE.AmbientLight(0xffffff, 0.7)
    this.scene.add(this.ambient)

    // 半球光提亮地面暗部，避免近处草地发黑
    this.hemi = new THREE.HemisphereLight(0xbfd9ff, 0x3a5a3a, 0.5)
    this.scene.add(this.hemi)

    this.sun = new THREE.DirectionalLight(0xfff2dd, 1.1)
    this.sun.castShadow = this.profile.shadows
    this.sun.shadow.mapSize.set(this.profile.shadowMapSize, this.profile.shadowMapSize)
    this.sun.shadow.camera.left = -100
    this.sun.shadow.camera.right = 100
    this.sun.shadow.camera.top = 100
    this.sun.shadow.camera.bottom = -100
    this.scene.add(this.sun)
  }

  private buildGround() {
    // 细分网格，逐顶点按统一高度函数抬升，形成地形起伏；加密细分减小斜面插值误差，避免角色落脚处陷地
    const geo = new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE, 140, 140)
    geo.rotateX(-Math.PI / 2)
    const pos = geo.attributes.position as THREE.BufferAttribute
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const z = pos.getZ(i)
      pos.setY(i, heightAt(x, z))
    }
    geo.computeVertexNormals()
    const mat = new THREE.MeshStandardMaterial({
      map: grassTexture(44, 44),
      roughness: 1,
    })
    const ground = new THREE.Mesh(geo, mat)
    ground.receiveShadow = true
    this.scene.add(ground)
  }

  private buildRoads() {
    const mkRoad = (w: number, d: number, x: number, z: number) => {
      const mat = new THREE.MeshStandardMaterial({
        map: roadTexture(w > d ? 30 : 1, w > d ? 1 : 30),
        roughness: 1,
      })
      // 细分网格，逐顶点按地形高度贴合，避免出城段穿入山坡或悬空
      const geo = new THREE.PlaneGeometry(w, d, Math.max(1, Math.round(w / 4)), 40)
      geo.rotateX(-Math.PI / 2)
      const pos = geo.attributes.position as THREE.BufferAttribute
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i) + x
        const vz = pos.getZ(i) + z
        pos.setY(i, heightAt(vx, vz) + 0.02)
      }
      geo.computeVertexNormals()
      const road = new THREE.Mesh(geo, mat)
      road.position.set(x, 0, z)
      road.receiveShadow = true
      this.scene.add(road)
    }
    // 纵向道路（沿 z 贯通）：中央主路宽 8，两侧次干道宽 6
    for (const x of this.roadV) {
      const w = x === 0 ? 8 : 6
      if (x === 0) {
        mkRoad(w, GROUND_SIZE, 0, 0)
      } else {
        const half = (GROUND_SIZE - w) / 2
        mkRoad(w, half, x, -(4 + half / 2))
        mkRoad(w, half, x, 4 + half / 2)
      }
    }
    // 横向道路（沿 x）：在中央交叉口断开为左右两段，避免叠层 z-fighting
    for (const z of this.roadH) {
      const w = z === 0 ? 8 : 6
      if (z === 0) {
        const half = (GROUND_SIZE - w) / 2
        mkRoad(half, w, -(4 + half / 2), 0)
        mkRoad(half, w, 4 + half / 2, 0)
      } else {
        const half = (GROUND_SIZE - w) / 2
        mkRoad(half, w, -(4 + half / 2), z)
        mkRoad(half, w, 4 + half / 2, z)
      }
    }
  }

  /** 距道路中心线过近（含路宽与退让）则视为在路面上，供建筑/树木避让 */
  private nearRoad(x: number, z: number): boolean {
    for (const rx of this.roadV) if (Math.abs(x - rx) < 5) return true
    for (const rz of this.roadH) if (Math.abs(z - rz) < 5) return true
    return false
  }

  private buildCityBlocks() {
    // 城市墙面配色板：暖米黄 / 砖红棕 / 青灰 / 浅棕 / 灰蓝 / 淡粉灰
    const palette = ['#c9b79c', '#b58a7a', '#9fb4b8', '#a89a86', '#8fa3bd', '#c2a9b0']
    const mats = palette.map(
      (c) =>
        new THREE.MeshStandardMaterial({
          map: wallTexture(c, 1, 2),
          roughness: 0.9,
        }),
    )
    let seed = 7
    const rand = () => {
      seed = (seed * 9301 + 49297) % 233280
      return seed / 233280
    }

    // 先按既有避让规则收集候选建筑位，记录材质下标；再按材质分组用 InstancedMesh 绘制，
    // 把 88 个独立 Mesh 的 draw call 收敛到 6 组以内。
    const candidates: { x: number; z: number; h: number; w: number; d: number; matIdx: number; y: number }[] = []
    for (let i = 0; i < 88; i++) {
      const x = (rand() - 0.5) * 180
      const z = (rand() - 0.5) * 180
      if (this.nearRoad(x, z)) continue
      if (this.nearSpot(x, z)) continue
      if (this.nearLandmark(x, z)) continue
      const h = 3 + rand() * 13
      const w = 4 + rand() * 6
      const d = 4 + rand() * 6
      const halfW = w / 2
      const halfD = d / 2
      // 与已落建筑保持间距，避免相邻方块互穿
      const gap = 1.5
      const clash = this.buildings.some(
        (b) => Math.abs(x - b.x) < b.halfW + halfW + gap && Math.abs(z - b.z) < b.halfD + halfD + gap,
      )
      if (clash) continue
      candidates.push({
        x, z, h, w, d,
        matIdx: Math.floor(rand() * mats.length),
        y: heightAt(x, z),
      })
    }

    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const v = new THREE.Vector3()
    const sc = new THREE.Vector3()
    const boxGeo = new THREE.BoxGeometry(1, 1, 1)

    // 逐材质分组落实例；碰撞/遮挡/避让口径与原独立 Mesh 一致
    mats.forEach((mat, matIdx) => {
      const group = candidates.filter((b) => b.matIdx === matIdx)
      if (group.length === 0) return
      const inst = new THREE.InstancedMesh(boxGeo, mat, group.length)
      group.forEach((b, i) => {
        v.set(b.x, b.y + b.h / 2, b.z)
        sc.set(b.w, b.h, b.d)
        m.compose(v, q, sc)
        inst.setMatrixAt(i, m)
        this.buildings.push({ x: b.x, z: b.z, halfW: b.w / 2, halfD: b.d / 2 })
        this.obstacles.push({ x: b.x, z: b.z, radius: Math.max(b.w, b.d) / 2 + 0.4, halfW: b.w / 2, halfD: b.d / 2 })
      })
      inst.castShadow = this.profile.shadows
      inst.receiveShadow = true
      inst.instanceMatrix.needsUpdate = true
      this.scene.add(inst)
      // 实例网格参与相机遮挡射线检测
      this.occluders.push(inst as unknown as THREE.Mesh)
    })
  }

  private buildTrees() {
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2b, roughness: 1 })
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x3f7d4a, roughness: 1 })
    let seed = 21
    const rand = () => {
      seed = (seed * 9301 + 49297) % 233280
      return seed / 233280
    }

    // 先按既有避让规则收集候选树位，再用两个 InstancedMesh 一次性绘制，
    // 避免每棵树各占一个 draw call。
    const slots: { x: number; z: number; s: number; y: number }[] = []
    const tryAdd = (x: number, z: number) => {
      if (this.nearSpot(x, z)) return
      if (this.nearLandmark(x, z)) return
      // 路口交叉处留空，避免行道树挤在十字路口
      if (Math.abs(x) < 10 && Math.abs(z) < 10) return
      if (this.nearRoad(x, z)) return
      // 避让已落建筑，避免树冠压楼
      const nearBuilding = this.buildings.some(
        (b) => Math.abs(x - b.x) < b.halfW + 1.4 && Math.abs(z - b.z) < b.halfD + 1.4,
      )
      if (nearBuilding) return
      const s = 0.8 + rand() * 0.5
      slots.push({ x, z, s, y: heightAt(x, z) })
    }

    // 沿横路（z=0）与竖路（x=0）两侧成行布置行道树
    const SPAN = 90
    const STEP = 14
    const OFF = 6.5
    for (let p = -SPAN; p <= SPAN; p += STEP) {
      tryAdd(p, OFF)
      tryAdd(p, -OFF)
      tryAdd(OFF, p)
      tryAdd(-OFF, p)
    }

    if (slots.length === 0) return

    const trunkGeo = new THREE.CylinderGeometry(0.25, 0.35, 1.6, 6)
    const leafGeo = new THREE.SphereGeometry(1.4, 8, 8)
    const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, slots.length)
    const leaves = new THREE.InstancedMesh(leafGeo, leafMat, slots.length)
    const m = new THREE.Matrix4()
    const q = new THREE.Quaternion()
    const v = new THREE.Vector3()
    const sc = new THREE.Vector3()

    slots.forEach((t, i) => {
      sc.setScalar(t.s)
      v.set(t.x, t.y + 0.8 * t.s, t.z)
      m.compose(v, q, sc)
      trunks.setMatrixAt(i, m)
      v.set(t.x, t.y + 2.4 * t.s, t.z)
      m.compose(v, q, sc)
      leaves.setMatrixAt(i, m)
      this.obstacles.push({ x: t.x, z: t.z, radius: 0.6 })
    })

    trunks.castShadow = this.profile.shadows
    leaves.castShadow = this.profile.shadows
    trunks.instanceMatrix.needsUpdate = true
    leaves.instanceMatrix.needsUpdate = true
    this.scene.add(trunks, leaves)
    // 实例网格同样参与相机遮挡射线检测
    this.occluders.push(trunks, leaves)
  }

  /** 水域点位：铺设可起伏的水面平面，纹理漂移 + 顶点正弦波纹 */
  private buildWater() {
    const waters: Record<string, [number, number]> = {
      qingtianhe: [18, 10],
      longyuanhu: [16, 14],
      dashahe: [26, 6],
    }
    SPOTS.forEach((spot) => {
      const size = waters[spot.id]
      if (!size) return
      const [x, z] = spot.position
      const waterMap = waterTexture(size[0] / 4, size[1] / 4)
      const mat = new THREE.MeshStandardMaterial({
        map: waterMap,
        roughness: 0.35,
        metalness: 0.1,
        transparent: true,
        opacity: 0.92,
      })
      // 细分网格，顶点可做几何起伏
      const geo = new THREE.PlaneGeometry(size[0], size[1], 14, 8)
      geo.rotateX(-Math.PI / 2)
      const pos = geo.attributes.position as THREE.BufferAttribute
      const base = new Float32Array(pos.count * 3)
      for (let i = 0; i < pos.count; i++) {
        base[i * 3] = pos.getX(i)
        base[i * 3 + 1] = pos.getY(i)
        base[i * 3 + 2] = pos.getZ(i)
      }
      const water = new THREE.Mesh(geo, mat)
      // 基线抬高 0.10：顶点波浪最低点不再低于周边地形（R11 水面边缘贴地问题）
      water.position.set(x, heightAt(x, z) + 0.1, z)
      water.receiveShadow = true
      this.scene.add(water)
      this.waters.push({
        mesh: water,
        geo,
        base,
        phase: Math.random() * Math.PI * 2,
        tex: waterMap,
        texSpeed: 0.02 + Math.random() * 0.01,
      })
    })
  }

  /** 按点位挂载精细地标 GLB；加载失败时保留对应程序化占位体块 */
  private buildLandmarks() {
    SPOTS.forEach((spot) => {
      const [x, z] = spot.position
      const baseY = heightAt(x, z)
      const holder = new THREE.Group()
      holder.position.set(x, baseY, z)
      this.scene.add(holder)

      const placeholder = new THREE.Group()
      placeholder.userData.isPlaceholder = true
      if (spot.id === 'longyuanhu') this.tvTower(placeholder)
      else if (spot.id === 'fengshanzhen') this.needle(placeholder)
      else if (spot.id === 'filmcity') this.gate(placeholder)
      holder.add(placeholder)

      this.mountLandmark(spot, holder, 0.7)
    })
  }

  /** 龙源湖电视塔占位：塔身 + 观景球 + 天线（局部坐标） */
  private tvTower(g: THREE.Group) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x8fa3bd, roughness: 0.8 })
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 9, 8), mat)
    body.position.set(0, 4.5, 0)
    body.castShadow = true
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(0.9, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0x4ea1ff, roughness: 0.6 }),
    )
    ball.position.set(0, 9.4, 0)
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2, 6), mat)
    antenna.position.set(0, 11, 0)
    g.add(body, ball, antenna)
  }

  /** 缝山针占位：倾斜钢针 + 尖顶 + 接地底座（局部坐标） */
  private needle(g: THREE.Group) {
    const mat = new THREE.MeshStandardMaterial({ color: 0xd8dde3, roughness: 0.5, metalness: 0.3 })
    // 底座垫块：消除杆底与地面的视觉缝隙（R11 针杆嵌入 0.3m 问题）
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 0.25, 8), mat)
    base.position.set(0, 0.125, 0)
    base.castShadow = true
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 7, 6), mat)
    rod.rotation.z = 0.35
    // 杆长 7，中心上移至 3.5，底端落在地面（相对 holder 基底 y=0）
    rod.position.set(0, 3.5, 0)
    rod.castShadow = true
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.9, 6), mat)
    tip.position.set(1.1, 6.9, 0)
    g.add(base, rod, tip)
  }

  /** 影视城牌坊占位：双柱 + 横梁（局部坐标） */
  private gate(g: THREE.Group) {
    const mat = new THREE.MeshStandardMaterial({ color: 0xa8543f, roughness: 0.85 })
    const colL = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 3, 8), mat)
    colL.position.set(-1.6, 1.5, 0)
    const colR = colL.clone()
    colR.position.x = 1.6
    const beam = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.6, 0.5), mat)
    beam.position.set(0, 3, 0)
    beam.castShadow = true
    g.add(colL, colR, beam)
  }

  /**
   * 挂载地标 GLB：缓存命中直接克隆；异步加载成功后移除占位并放入模型，
   * 失败则保留调用方已加入的程序化占位作为回退。
   */
  private mountLandmark(
    spot: SpotConfig,
    parent: THREE.Group,
    scale: number,
    opts?: { keepWithTiles?: boolean; y?: number },
  ) {
    if (!LANDMARK_GLBS.has(spot.id)) return
    const attach = (src: THREE.Group) => {
      parent.children
        .filter((c) => c.userData.isPlaceholder)
        .forEach((c) => parent.remove(c))
      const clone = src.clone()
      clone.userData.sharedAsset = true
      // 独立实景子地图的地标模型需要与瓦片共存；旧点位仍由瓦片替换
      clone.userData.isFallbackVisual = !opts?.keepWithTiles
      clone.position.y = opts?.y ?? 0
      clone.scale.setScalar(scale)
      clone.traverse((o) => {
        const m = o as THREE.Mesh
        if (m.isMesh) {
          m.castShadow = true
          m.receiveShadow = true
        }
      })
      parent.add(clone)
    }
    const cached = this.landmarkCache.get(spot.id)
    if (cached) {
      attach(cached)
      return
    }
    this.landmarkLoader.load(
      modelUrl(`${ASSET_DIRS.landmarkModels}/${spot.id}.glb`),
      (gltf) => {
        const root = gltf.scene
        this.landmarkCache.set(spot.id, root)
        attach(root)
      },
      undefined,
      () => console.warn('[landmark] GLB fallback to placeholder:', spot.id),
    )
  }

  /** 与景点/沙盘点位距离过近则避让，避免压住标记；沙盘展台范围大，单独放大避让半径 */
  private nearSpot(x: number, z: number): boolean {
    return SPOTS.some((s) => {
      const r = s.type === 'sandtable' ? 15 : 8
      const dx = s.position[0] - x
      const dz = s.position[1] - z
      return dx * dx + dz * dz < r * r
    })
  }

  /** 新地标标记也参与建筑/树木避让，避免体块压住点位 */
  private nearLandmark(x: number, z: number): boolean {
    return LANDMARKS.some((l) => {
      const dx = l.position[0] - x
      const dz = l.position[1] - z
      return dx * dx + dz * dz < 2.6 * 2.6
    })
  }

  /** 在某条道路上取一个随机点：vertical 固定 x 沿路走，否则固定 z */
  private randomRoadPoint(rand: () => number): [number, number] {
    const vertical = rand() > 0.5
    const line = vertical
      ? this.roadV[Math.floor(rand() * this.roadV.length)]
      : this.roadH[Math.floor(rand() * this.roadH.length)]
    const along = (rand() - 0.5) * 160
    return vertical ? [line, along] : [along, line]
  }

  /** 程序化低多边形路人：沿街道游走，带摆臂摆腿动画 */
  private buildPedestrians() {
    const skinColors = [0xf2c9a0, 0xe8b98a, 0xc98d63]
    const tops = ['#4ea1ff', '#52d98a', '#ff8c42', '#c2a9b0', '#9fb4b8', '#b58a7a']
    const pants = ['#3a4250', '#556274', '#4a3f35', '#2b2b2b']
    let seed = 31
    const rand = () => {
      seed = (seed * 9301 + 49297) % 233280
      return seed / 233280
    }

    const N = 14
    for (let i = 0; i < N; i++) {
      const [sx, sz] = this.randomRoadPoint(rand)
      const topMat = new THREE.MeshStandardMaterial({ color: tops[Math.floor(rand() * tops.length)], roughness: 0.9 })
      const pantMat = new THREE.MeshStandardMaterial({ color: pants[Math.floor(rand() * pants.length)], roughness: 1 })
      const skinMat = new THREE.MeshStandardMaterial({ color: skinColors[Math.floor(rand() * skinColors.length)], roughness: 0.9 })

      const g = new THREE.Group()
      const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.7, 0.3), topMat)
      torso.position.y = 1.05
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.22, 10, 8), skinMat)
      head.position.y = 1.6
      const legGeo = new THREE.BoxGeometry(0.18, 0.6, 0.2)
      legGeo.translate(0, -0.3, 0)
      const legL = new THREE.Mesh(legGeo, pantMat)
      legL.position.set(-0.13, 0.72, 0)
      const legR = new THREE.Mesh(legGeo, pantMat)
      legR.position.set(0.13, 0.72, 0)
      const armGeo = new THREE.BoxGeometry(0.15, 0.6, 0.18)
      armGeo.translate(0, -0.3, 0)
      const armL = new THREE.Mesh(armGeo, topMat)
      armL.position.set(-0.34, 1.3, 0)
      const armR = new THREE.Mesh(armGeo, topMat)
      armR.position.set(0.34, 1.3, 0)
      g.add(torso, head, legL, legR, armL, armR)
      g.position.set(sx, heightAt(sx, sz), sz)
      this.scene.add(g)

      const [tx, tz] = this.randomRoadPoint(rand)
      this.pedestrians.push({
        group: g,
        legL, legR, armL, armR,
        speed: 1.4 + rand() * 1.1,
        targetX: tx,
        targetZ: tz,
        phase: rand() * 6.28,
      })
    }
  }

  /** 行人逐帧游走：朝目标点移动、贴地形、朝向行进方向并摆臂摆腿；到达后换路点 */
  private updatePedestrians(dt: number) {
    for (const p of this.pedestrians) {
      const g = p.group
      const dx = p.targetX - g.position.x
      const dz = p.targetZ - g.position.z
      const dist = Math.hypot(dx, dz)
      if (dist < 2) {
        const [tx, tz] = this.randomRoadPoint(Math.random)
        p.targetX = tx
        p.targetZ = tz
        continue
      }
      const nx = dx / dist
      const nz = dz / dist
      g.position.x += nx * p.speed * dt
      g.position.z += nz * p.speed * dt
      g.position.y = heightAt(g.position.x, g.position.z)
      g.rotation.y = Math.atan2(nx, nz)
      p.phase += dt * 8
      const swing = Math.sin(p.phase) * 0.4
      p.legL.rotation.x = swing
      p.legR.rotation.x = -swing
      p.armL.rotation.x = -swing
      p.armR.rotation.x = swing
    }
  }

  /** 城市沙盘：抬高展台 + 微缩体块群，作为与景点同级的模块 */
  buildSandtable(spot: SpotConfig) {
    const [x, z] = spot.position
    const group = new THREE.Group()
    group.position.set(x, heightAt(x, z), z)

    const baseMat = new THREE.MeshStandardMaterial({ color: 0x223047, roughness: 0.8 })
    const base = new THREE.Mesh(new THREE.BoxGeometry(26, 1, 26), baseMat)
    base.position.y = 0.5
    base.receiveShadow = true
    group.add(base)
    this.occluders.push(base)

    // 沙盘内微缩片区体块（4×4 网格排布，避免互相穿插）
    const miniMat = new THREE.MeshStandardMaterial({ color: 0xb9c6d6, roughness: 0.9 })
    let seed = 5
    const rand = () => {
      seed = (seed * 9301 + 49297) % 233280
      return seed / 233280
    }
    const COLS = 4
    for (let i = 0; i < 16; i++) {
      const gx = i % COLS
      const gz = Math.floor(i / COLS)
      const mx = -7.5 + gx * 5 + (rand() - 0.5) * 1.4
      const mz = -7.5 + gz * 5 + (rand() - 0.5) * 1.4
      const h = 0.4 + rand() * 1.6
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.2, h, 1.2), miniMat)
      box.position.set(mx, 1 + h / 2, mz)
      group.add(box)
    }

    // 沙盘内简化路网（一横一竖正交），抬离展台顶面避免与体块底座穿插
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x556274, roughness: 1 })
    const r1 = new THREE.Mesh(new THREE.PlaneGeometry(22, 0.6), roadMat)
    r1.rotation.x = -Math.PI / 2
    r1.position.y = 1.03
    group.add(r1)
    const r2 = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 22), roadMat)
    r2.rotation.x = -Math.PI / 2
    r2.position.y = 1.03
    group.add(r2)

    this.scene.add(group)
    // 展台整体纳入碰撞，玩家不会走上展台或穿过体块
    this.obstacles.push({ x, z, radius: 13 })
  }

  /** 生成参与深度遮挡的文字标签 Sprite：被建筑挡住时正确隐藏，不再穿透模型显示 */
  private makeLabelSprite(text: string, fontSize = 13, accent = '#4ea1ff', scale = 0.011): THREE.Sprite {
    const padX = 12
    const padY = 8
    const cv = document.createElement('canvas')
    let ctx = cv.getContext('2d')!
    ctx.font = `bold ${fontSize}px "Microsoft YaHei", sans-serif`
    const tw = Math.ceil(ctx.measureText(text).width)
    cv.width = tw + padX * 2
    cv.height = fontSize + padY * 2
    ctx = cv.getContext('2d')!
    ctx.font = `bold ${fontSize}px "Microsoft YaHei", sans-serif`
    ctx.textBaseline = 'middle'
    ctx.fillStyle = 'rgba(10,18,30,.62)'
    ctx.fillRect(0, 0, cv.width, cv.height)
    ctx.fillStyle = accent
    ctx.fillRect(0, 0, 3, cv.height)
    ctx.fillStyle = '#e8eef7'
    ctx.fillText(text, padX, cv.height / 2)
    const tex = new THREE.CanvasTexture(cv)
    tex.colorSpace = THREE.SRGBColorSpace
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: true,
      depthWrite: false,
    })
    const sprite = new THREE.Sprite(mat)
    sprite.userData.baseScaleX = cv.width * scale
    sprite.userData.baseScaleY = cv.height * scale
    sprite.scale.set(cv.width * scale, cv.height * scale, 1)
    return sprite
  }

  /** 为点位生成标记（立柱 + 顶部色标 + 文字标签） */
  addSpotMarker(spot: SpotConfig) {
    const [x, z] = spot.position
    const group = new THREE.Group()
    group.position.set(x, heightAt(x, z), z)

    const isSand = spot.type === 'sandtable'
    const color = isSand ? 0xffd166 : 0x4ea1ff

    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.18, 0.18, 2.2, 8),
      new THREE.MeshStandardMaterial({ color: 0xcccccc }),
    )
    pillar.position.y = 1.1
    group.add(pillar)

    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(0.5, 12, 12),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.35 }),
    )
    ball.position.y = 2.6
    ball.userData.spotId = spot.id
    group.add(ball)
    this.pickables.push(ball)

    const label = this.makeLabelSprite(spot.name, 13)
    label.position.set(0, 3.4, 0)
    group.add(label)

    this.scene.add(group)
    this.markers.set(spot.id, group)
    this.obstacles.push({ x, z, radius: 0.7 })
  }

  getMarker(id: string): THREE.Group | undefined {
    return this.markers.get(id)
  }

  /** 新地标：细杆 + 分类图标 + 彩色标签，点击可定位并打开图鉴卡 */
  addLandmarkMarker(landmark: LandmarkConfig) {
    const [x, z] = landmark.position
    const baseY = heightAt(x, z)
    const color = LANDMARK_COLORS[landmark.category]
    const group = new THREE.Group()
    group.position.set(x, baseY, z)

    // 地面光环：全域俯瞰时也能看清点位分布
    const halo = new THREE.Mesh(
      new THREE.CircleGeometry(0.85, 20),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.42,
        depthWrite: false,
        side: THREE.DoubleSide,
      }),
    )
    halo.rotation.x = -Math.PI / 2
    halo.position.y = 0.03
    group.add(halo)

    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.09, 0.12, 1.55, 6),
      new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.65 }),
    )
    stem.position.y = 0.78
    group.add(stem)

    const iconMat = new THREE.MeshStandardMaterial({
      color,
      emissive: color,
      emissiveIntensity: 0.32,
      roughness: 0.45,
      metalness: 0.05,
    })
    let icon: THREE.Mesh
    if (landmark.category === '山水景区') {
      icon = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.95, 5), iconMat)
      icon.position.y = 2.0
    } else if (landmark.category === '城市地标') {
      icon = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.95, 0.42), iconMat)
      icon.position.y = 2.0
    } else if (landmark.category === '人文古建') {
      icon = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.55, 4), iconMat)
      icon.position.y = 2.05
      const eave = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.12, 0.62), iconMat)
      eave.position.y = 1.78
      group.add(eave)
    } else if (landmark.category === '红色工业') {
      icon = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.1, 6, 14), iconMat)
      icon.position.y = 2.0
    } else {
      icon = new THREE.Mesh(new THREE.OctahedronGeometry(0.46), iconMat)
      icon.position.y = 2.0
    }
    icon.castShadow = true
    icon.userData.landmarkId = landmark.id
    group.add(icon)
    this.pickables.push(icon)

    const label = this.makeLabelSprite(
      landmark.name,
      14,
      LANDMARK_CSS[landmark.category],
      0.02,
    )
    label.position.set(0, 2.85, 0)
    group.add(label)

    this.scene.add(group)
    this.landmarkMarkers.push({
      group,
      label,
      major: MAJOR_LANDMARK_IDS.has(landmark.id),
    })
    this.obstacles.push({ x, z, radius: 0.55 })
  }

  /**
   * 地标标签：小屏只保留近处点位；标签按屏幕像素定尺，
   * 不再随距离放大，避免走到牌子下时文字变成遮满画面的大块。
   * 同时做屏幕安全区裁剪：不压 HUD、不贴边、不互相叠字。
   */
  private updateLandmarkLabels() {
    const cam = this.camera.position
    const tmp = new THREE.Vector3()
    const projected = new THREE.Vector3()
    const viewportW = Math.max(1, this.renderer.domElement.clientWidth)
    const viewportH = Math.max(1, this.renderer.domElement.clientHeight)
    const tanHalfFov = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) * 0.5)
    const compact = viewportW < 900 || viewportH < 520
    const hudRects = this.hudOccluders()
    for (const item of this.landmarkMarkers) {
      item.label.getWorldPosition(tmp)
      const dist = cam.distanceTo(tmp)
      const showDist = item.major ? (compact ? 100 : 122) : compact ? 40 : 58
      if (dist >= showDist) {
        item.label.visible = false
        continue
      }
      // 目标屏幕高度：核心地标略大；桌面端比手机端大一档，保持可读
      const targetPx = item.major ? (compact ? 17 : 24) : compact ? 13 : 20
      const worldPerPx = (2 * tanHalfFov * dist) / viewportH
      const height = Math.min(10, Math.max(0.05, targetPx * worldPerPx))
      const bx = (item.label.userData.baseScaleX as number) ?? 1
      const by = (item.label.userData.baseScaleY as number) ?? 1
      const aspect = bx / Math.max(0.001, by)
      item.label.scale.set(height * aspect, height, 1)

      projected.copy(tmp).project(this.camera)
      const sx = (projected.x * 0.5 + 0.5) * viewportW
      const sy = (-projected.y * 0.5 + 0.5) * viewportH
      const halfW = (targetPx * aspect) / 2
      const halfH = targetPx / 2
      const rect = {
        left: sx - halfW,
        right: sx + halfW,
        top: sy - halfH,
        bottom: sy + halfH,
      }
      const margin = 4
      const offscreen =
        rect.left < margin ||
        rect.right > viewportW - margin ||
        rect.top < margin ||
        rect.bottom > viewportH - margin
      const underHud = hudRects.some(
        (h) =>
          rect.left < h.right &&
          rect.right > h.left &&
          rect.top < h.bottom &&
          rect.bottom > h.top,
      )
      item.label.visible = !offscreen && !underHud
    }
  }

  /** 当前 HUD 的屏幕矩形；地标标签不得压住这些控件。 */
  private hudOccluders(): DOMRect[] {
    const selectors = [
      '#hud .top',
      '#btn-settings',
      '#settings-menu',
      '#spot-list',
      '#joystick',
      '#btn-jump',
      '#info-panel',
      '#submap .submap-card',
      '#submap-back',
    ]
    const rects: DOMRect[] = []
    for (const sel of selectors) {
      const el = document.querySelector<HTMLElement>(sel)
      if (!el || el.classList.contains('hidden')) continue
      const style = getComputedStyle(el)
      if (style.display === 'none' || style.visibility === 'hidden') continue
      const rect = el.getBoundingClientRect()
      if (rect.width > 2 && rect.height > 2) rects.push(rect)
    }
    return rects
  }


  getPickables(): THREE.Object3D[] {
    return this.pickables
  }

  getObstacles(): Obstacle[] {
    return this.obstacles
  }

  getOccluders(): THREE.Mesh[] {
    return this.occluders
  }

  /** 渲染性能与档位快照（调试面板与后续性能预算观测使用） */
  getPerformanceInfo() {
    const info = this.renderer.info
    return {
      tier: this.profile.tier,
      tierLabel: this.profile.label,
      dpr: Number(this.renderer.getPixelRatio().toFixed(2)),
      calls: info.render.calls,
      triangles: info.render.triangles,
      geometries: info.memory.geometries,
      textures: info.memory.textures,
    }
  }

  /** 视角定位到指定点位上方（骨架：直接设置，平滑过渡后续迭代） */
  flyTo(position: [number, number]) {
    const [x, z] = position
    const groundY = heightAt(x, z)
    this.camera.position.set(x, groundY + 24, z + 18)
    this.camera.lookAt(x, groundY, z)
  }

  frameOverview() {
    this.camera.position.set(0, 60, 70)
    this.camera.lookAt(0, 0, 0)
  }

  /* ---------- 子地图三维场景（3D Tiles） ---------- */
  /** 进入子地图：隐藏主场景物件，搭建 3D Tiles 子场景并切到子场景机位 */
  showSubMap(spot: SpotConfig) {
    this.hideMainWorld()
    this.subGroup = this.buildSubMap(spot)
    this.scene.add(this.subGroup)
    this.mountTiles(spot, this.subGroup)
    // 机位可随子地图配置；默认偏左取景，给右侧信息卡留出画面
    const cam = spot.view?.camera ?? [3, 7, 17]
    const target = spot.view?.target ?? [0, 2.2, 0]
    this.camera.position.set(cam[0], cam[1], cam[2])
    this.camera.lookAt(target[0], target[1], target[2])
  }

  /** 退出子地图：拆除占位场景并恢复主场景可见性 */
  /** 沿祖先链判断是否属于 GLB 共享资源子树（缓存复用，退出时不释放几何/材质） */
  private isSharedAsset(o: THREE.Object3D): boolean {
    let cur: THREE.Object3D | null = o
    while (cur) {
      if (cur.userData?.sharedAsset) return true
      cur = cur.parent
    }
    return false
  }

  hideSubMap() {
    this.tilesRenderer?.dispose()
    this.tilesRenderer = null
    this.tilesRoot = null
    this.subDragId = null
    if (this.subGroup) {
      this.scene.remove(this.subGroup)
      this.subGroup.traverse((o) => {
        if (this.isSharedAsset(o)) return
        const mesh = o as THREE.Mesh
        if (mesh.geometry) mesh.geometry.dispose()
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined
        const release = (m: THREE.Material) => {
          const withMap = m as THREE.MeshStandardMaterial
          if (withMap.map) withMap.map.dispose()
          m.dispose()
        }
        if (Array.isArray(mat)) mat.forEach(release)
        else if (mat) release(mat)
      })
      this.subGroup = null
    }
    this.restoreMainWorld()
  }

  private hideMainWorld() {
    this.savedVisibility = []
    this.scene.children.forEach((c) => {
      if (c instanceof THREE.Light) return
      this.savedVisibility.push([c, c.visible])
      c.visible = false
    })
  }

  private restoreMainWorld() {
    this.savedVisibility.forEach(([c, v]) => {
      c.visible = v
    })
    this.savedVisibility = []
  }

  private buildSubMap(spot: SpotConfig): THREE.Group {
    const g = new THREE.Group()
    const ground = new THREE.Mesh(
      new THREE.CircleGeometry(19, 40),
      new THREE.MeshStandardMaterial({ color: 0x3d5a44, roughness: 1 }),
    )
    ground.rotation.x = -Math.PI / 2
    ground.receiveShadow = true
    g.add(ground)

    this.addSubMapLandmark(g, spot)

    // 实景图展示牌：3D Tiles 加载成功后隐藏，作为无瓦片时的回退
    if (spot.image) {
      const board = new THREE.Group()
      board.userData.isFallbackVisual = true
      board.position.set(-10.5, 0, 1.5)
      board.rotation.y = 0.55
      const tex = new THREE.TextureLoader().load(spot.image)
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
      g.add(board)
    }

    const labelHeight = Math.min(9.6, Math.max(5.2, (spot.view?.modelHeight ?? 0) + 5.8))
    const label = this.makeLabelSprite(spot.name, 16, '#4ea1ff', 0.026)
    label.position.set(0, labelHeight, 0)
    g.add(label)

    return g
  }

  /** 子地图拖动旋转：仅在 3D Tiles 场景激活时生效 */
  private bindSubmapDrag() {
    const el = this.renderer.domElement
    el.addEventListener('pointerdown', (e) => {
      if (!this.tilesRoot || e.button !== 0) return
      this.subDragId = e.pointerId
      this.subDragX = e.clientX
      this.subYawStart = this.tilesRoot.rotation.y
    })
    el.addEventListener('pointermove', (e) => {
      if (!this.tilesRoot || this.subDragId !== e.pointerId) return
      this.tilesRoot.rotation.y = this.subYawStart + (e.clientX - this.subDragX) * 0.008
    })
    const end = (e: PointerEvent) => {
      if (this.subDragId === e.pointerId) this.subDragId = null
    }
    el.addEventListener('pointerup', end)
    el.addEventListener('pointercancel', end)
  }

  /** 加载点位 3D Tiles；成功后隐藏程序化占位与展示牌，失败保留回退 */
  private mountTiles(spot: SpotConfig, group: THREE.Group) {
    try {
      const tiles = new TilesRenderer(assetUrl(`${ASSET_DIRS.tiles}/${spot.id}/tileset.json`))
      this.tilesRenderer = tiles
      // 外层 yaw 组负责交互旋转，避免与 TilesRenderer 自身矩阵更新冲突
      const yaw = new THREE.Group()
      yaw.add(tiles.group)
      yaw.rotation.y = spot.view?.yaw ?? -0.35
      this.tilesRoot = yaw
      tiles.setCamera(this.camera)
      tiles.setResolutionFromRenderer(this.camera, this.renderer)
      group.add(yaw)
      let revealed = false
      tiles.addEventListener('load-model', () => {
        if (revealed) return
        revealed = true
        group.traverse((o) => {
          if (o.userData.isFallbackVisual) o.visible = false
          const mesh = o as THREE.Mesh
          if (mesh.isMesh) {
            mesh.castShadow = true
            mesh.receiveShadow = true
          }
        })
      })
      tiles.addEventListener('load-error', (e: { error?: Error }) => {
        console.warn('[tiles] load-error', spot.id, e?.error?.message ?? '')
      })
    } catch (err) {
      console.warn('[tiles] init failed, fallback to placeholder:', spot.id, err)
    }
  }

  /** 子地图中心占位地标：按点位类别分别用山体 / 湖面 / 牌坊 / 微缩体块群表达 */
  private addSubMapLandmark(g: THREE.Group, spot: SpotConfig) {
    const ph = new THREE.Group()
    ph.userData.isPlaceholder = true
    ph.userData.isFallbackVisual = true
    g.add(ph)
    const cat = spot.category
    if (cat === '山水景区') {
      const m1 = new THREE.Mesh(
        new THREE.ConeGeometry(3, 5.5, 7),
        new THREE.MeshStandardMaterial({ color: 0x5e7d54, roughness: 1 }),
      )
      m1.position.set(-1.5, 2.75, -1)
      const m2 = new THREE.Mesh(
        new THREE.ConeGeometry(2.2, 4, 7),
        new THREE.MeshStandardMaterial({ color: 0x6d8a5e, roughness: 1 }),
      )
      m2.position.set(2, 2, -1.5)
      ph.add(m1, m2)
    } else if (cat === '城市公园') {
      const lake = new THREE.Mesh(
        new THREE.CircleGeometry(2.6, 24),
        new THREE.MeshStandardMaterial({ color: 0x4ea1ff, roughness: 0.4, transparent: true, opacity: 0.85 }),
      )
      lake.rotation.x = -Math.PI / 2
      lake.position.y = 0.03
      const isl = new THREE.Mesh(
        new THREE.ConeGeometry(0.8, 1.4, 6),
        new THREE.MeshStandardMaterial({ color: 0x3f7d4a }),
      )
      isl.position.set(0, 0.7, 0)
      ph.add(lake, isl)
    } else if (cat === '城市地标') {
      const red = new THREE.MeshStandardMaterial({ color: 0xa8543f, roughness: 0.85 })
      const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 3, 0.5), red)
      c1.position.set(-2, 1.5, 0)
      const c2 = c1.clone()
      c2.position.x = 2
      const beam = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.7, 0.6), red)
      beam.position.y = 3
      ph.add(c1, c2, beam)
    } else {
      let seed = 3
      const rand = () => {
        seed = (seed * 9301 + 49297) % 233280
        return seed / 233280
      }
      const mm = new THREE.MeshStandardMaterial({ color: 0xb9c6d6, roughness: 0.9 })
      for (let i = 0; i < 10; i++) {
        const h = 0.5 + rand() * 1.6
        const b = new THREE.Mesh(new THREE.BoxGeometry(1, h, 1), mm)
        b.position.set(-3 + rand() * 6, h / 2, -2 + rand() * 4)
        ph.add(b)
      }
    }
    // 有精细 GLB 的点位：加载成功后替换类别占位
    this.mountLandmark(spot, g, 0.8, {
      keepWithTiles: Boolean(spot.view?.keepModel),
      y: spot.view?.modelHeight ?? 0,
    })
  }

  update(dt = 0.016) {
    if (this.autoCycle) this.timeOfDay = (this.timeOfDay + dt / DAY_LENGTH) % 1
    this.applyEnvironment()
    this.updatePedestrians(dt)
    this.labelTick += dt
    if (this.labelTick > 0.18) {
      this.labelTick = 0
      this.updateLandmarkLabels()
    }
    // 子地图 3D Tiles：按当前相机计算瓦片 LOD 与加载
    this.tilesRenderer?.update()

    // 水面：纹理漂移 + 顶点正弦起伏，呈现流动波纹
    this.waterTime += dt
    for (const w of this.waters) {
      w.tex.offset.x += w.texSpeed * dt
      w.tex.offset.y += w.texSpeed * 0.6 * dt
      const pos = w.geo.attributes.position as THREE.BufferAttribute
      const t = this.waterTime + w.phase
      for (let i = 0; i < pos.count; i++) {
        const bx = w.base[i * 3]
        const bz = w.base[i * 3 + 2]
        const y =
          Math.sin(bx * 0.5 + t * 1.6) * 0.05 + Math.cos(bz * 0.45 + t * 1.2) * 0.035
        pos.setY(i, w.base[i * 3 + 1] + y)
      }
      pos.needsUpdate = true
      w.geo.computeVertexNormals()
    }
    this.renderer.render(this.scene, this.camera)
  }

  /** 按当前时刻与天气，联动太阳、环境光、背景色与雾 */
  private applyEnvironment() {
    const t = this.timeOfDay
    // 0.22~0.78 视为白天，正弦过渡出日出日落
    const day = Math.max(0, Math.sin(((t - 0.22) / 0.56) * Math.PI))
    // 黄昏强度：靠近日出 / 日落时刻
    const dusk = Math.max(
      0,
      1 - Math.min(Math.abs(t - 0.25), Math.abs(t - 0.75)) / 0.12,
    )

    // 太阳绕东西向弧运动
    const ang = (t - 0.25) * Math.PI * 2
    this.sun.position.set(Math.cos(ang) * 60, Math.sin(ang) * 70, 25)
    this.sun.intensity = 0.15 + 1.0 * day
    const sunDay = new THREE.Color(0xfff2dd)
    const sunDusk = new THREE.Color(0xff9a55)
    this.sun.color.copy(sunDay).lerp(sunDusk, dusk * 0.6)

    this.ambient.intensity = 0.3 + 0.45 * day
    this.hemi.intensity = 0.25 + 0.35 * day

    // 背景与雾：夜间深、白天亮，黄昏染橙
    const nightSky = new THREE.Color(0x0e1726)
    const daySky = new THREE.Color(0xa8cbe8)
    const duskSky = new THREE.Color(0xd99a6b)
    const sky = nightSky.lerp(daySky, day)
    sky.lerp(duskSky, dusk * 0.5)
    this.scene.background = sky

    const fog = this.scene.fog as THREE.Fog
    fog.color.copy(sky)
    if (this.weather === 'fog') {
      fog.near = 25
      fog.far = 90
    } else {
      fog.near = 80
      fog.far = 220
    }
  }

  /** 跳到指定时刻（0~1）；传入后暂停自动循环，便于逐段查看 */
  setTimeOfDay(t: number, auto = false) {
    this.timeOfDay = ((t % 1) + 1) % 1
    this.autoCycle = auto
  }

  setWeather(w: WeatherKind) {
    this.weather = w
  }

  getHeightAt(x: number, z: number): number {
    return heightAt(x, z)
  }

  resize() {
    const w = this.container.clientWidth
    const h = this.container.clientHeight
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.renderer.setSize(w, h)
  }

  /** 释放场景内几何体、材质、贴图并移除标签层与渲染器 */
  dispose() {
    this.scene.traverse((obj) => {
      const inst = obj as THREE.InstancedMesh
      if (inst.isInstancedMesh) inst.dispose()
      const mesh = obj as THREE.Mesh
      if (mesh.geometry) mesh.geometry.dispose()
      const material = mesh.material as THREE.Material | THREE.Material[] | undefined
      const release = (m: THREE.Material) => {
        const withMap = m as THREE.MeshStandardMaterial
        if (withMap.map) withMap.map.dispose()
        m.dispose()
      }
      if (Array.isArray(material)) material.forEach(release)
      else if (material) release(material)
    })
    // 释放地标 GLB 缓存的源场景几何/材质（与克隆共享，dispose 幂等）
    this.landmarkCache.forEach((root) => {
      root.traverse((obj) => {
        const mesh = obj as THREE.Mesh
        if (mesh.geometry) mesh.geometry.dispose()
        const material = mesh.material as THREE.Material | THREE.Material[] | undefined
        const release = (m: THREE.Material) => {
          const withMap = m as THREE.MeshStandardMaterial
          if (withMap.map) withMap.map.dispose()
          m.dispose()
        }
        if (Array.isArray(material)) material.forEach(release)
        else if (material) release(material)
      })
    })
    this.landmarkCache.clear()
    // 兜底：退出时若仍挂着瓦片渲染器，一并释放
    this.tilesRenderer?.dispose()
    this.tilesRenderer = null
    this.renderer.dispose()
  }

  get bound() {
    return BOUND
  }
}
