import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { TilesRenderer } from '3d-tiles-renderer/three'
import { SPOTS, type SpotConfig } from '../data/spots'
import { LANDMARKS, type LandmarkCategory, type LandmarkConfig } from '../data/landmarks'
import { compressedModelUrl, modelUrl, assetUrl, ASSET_DIRS } from '../config/assets'
import { createGltfLoader } from './modelLoader'
import { detectProfile, type TierProfile } from '../config/deviceTier'
import { SCENE_SETTINGS } from '../config/sceneSettings'
import { grassTexture, roadTexture, wallTexture, waterTexture } from '../textures/TextureFactory'
import { heightAt, slopeAt } from './terrain'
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
  private landmarkLoader: GLTFLoader = createGltfLoader()
  private landmarkCache = new Map<string, THREE.Group>()
  /** 主地图地标 holder 注册表：按玩家距离控制 GLB 克隆显隐，降低远处绘制开销 */
  private landmarkHolders: { holder: THREE.Group; x: number; z: number }[] = []
  /** 微缩地标共享材质缓存（按颜色复用，避免 44 个地标各建一套） */
  private lmMatCache = new Map<string, THREE.MeshStandardMaterial>()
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
    this.buildStreetDetails()
    this.buildCityBlocks()
    this.buildMountainProps()
    this.buildTrees()
    this.buildWater()
    this.buildLandmarks()
    this.buildPedestrians()
  }

  /**
   * 灯光池：场景只固定三盏基础灯（环境光 / 半球光 / 平行光），切场景只改
   * 强度、位置与色温，不新增 / 删除光源，避免反复重编译 shader 与灯光堆叠。
   */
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
    // 按海拔写入顶点色：低地草绿 → 山腰黄绿 → 高坡灰岩 → 峰顶浅雪
    const colors = new Float32Array(pos.count * 3)
    const cLow = new THREE.Color(0xffffff)
    const cMid = new THREE.Color(0xd9d98f)
    const cHigh = new THREE.Color(0x9aa0a2)
    const cPeak = new THREE.Color(0xe8eef0)
    const tmpColor = new THREE.Color()
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i)
      const z = pos.getZ(i)
      const h = heightAt(x, z)
      pos.setY(i, h)
      if (h < 2.5) tmpColor.copy(cLow).lerp(cMid, Math.max(0, h) / 2.5)
      else if (h < 8) tmpColor.copy(cMid).lerp(cHigh, (h - 2.5) / 5.5)
      else tmpColor.copy(cHigh).lerp(cPeak, Math.min(1, (h - 8) / 9))
      colors[i * 3] = tmpColor.r
      colors[i * 3 + 1] = tmpColor.g
      colors[i * 3 + 2] = tmpColor.b
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
    geo.computeVertexNormals()
    const mat = new THREE.MeshStandardMaterial({
      map: grassTexture(44, 44),
      vertexColors: true,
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
      // 细分网格，采样步长与地形网格（220/140≈1.57m）同级，
      // 消除长边 2.7m 稀疏采样与地形插值面交错导致的「山路破碎黑条」穿模
      const segW = Math.max(2, Math.round(w / 1.5))
      const segD = Math.max(2, Math.round(d / 1.5))
      const geo = new THREE.PlaneGeometry(w, d, segW, segD)
      geo.rotateX(-Math.PI / 2)
      const pos = geo.attributes.position as THREE.BufferAttribute
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i) + x
        const vz = pos.getZ(i) + z
        // 抬升 0.08m，高于地形同点插值面，彻底盖住山体纹理
        pos.setY(i, heightAt(vx, vz) + 0.08)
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

  /**
   * 街道家具：车道虚线、路口斑马线、路沿石、双排路灯、行道绿化带。
   * 全部按几何+材质归桶后实例化绘制，复用 nearSpot/nearLandmark 避让点位。
   */
  private buildStreetDetails() {
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xe8e2c8 })
    const curbMat = new THREE.MeshStandardMaterial({ color: 0x9fa6ae, roughness: 1 })
    const poleMat = new THREE.MeshStandardMaterial({ color: 0x5c6672, roughness: 0.8, metalness: 0.3 })
    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xfff0d0,
      emissive: 0xffd68a,
      emissiveIntensity: 0.35,
      roughness: 0.5,
    })
    const hedgeMat = new THREE.MeshStandardMaterial({ color: 0x4c7a4a, roughness: 1 })
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2b, roughness: 1 })

    const box = new THREE.BoxGeometry(1, 1, 1)
    const poleGeo = new THREE.CylinderGeometry(0.07, 0.1, 1, 6)
    const lampGeo = new THREE.SphereGeometry(0.22, 8, 6)
    const hedgeGeo = new THREE.SphereGeometry(0.72, 7, 5)

    const buckets = new Map<string, {
      geometry: THREE.BufferGeometry
      material: THREE.Material
      matrices: THREE.Matrix4[]
    }>()
    const q = new THREE.Quaternion()
    const v = new THREE.Vector3()
    const sc = new THREE.Vector3()
    const add = (
      key: string, geometry: THREE.BufferGeometry, material: THREE.Material,
      px: number, py: number, pz: number, sx: number, sy: number, sz: number,
    ) => {
      let b = buckets.get(key)
      if (!b) {
        b = { geometry, material, matrices: [] }
        buckets.set(key, b)
      }
      v.set(px, py, pz)
      sc.set(sx, sy, sz)
      b.matrices.push(new THREE.Matrix4().compose(v, q, sc))
    }
    const free = (x: number, z: number) =>
      !this.nearSpot(x, z) && !this.nearLandmark(x, z)
    /** 山路上不摆城市家具：坡度/起伏大的路段只保留路面本身，避免灯杆/虚线/路沿插进草坡 */
    const gentle = (x: number, z: number) => slopeAt(x, z) < 0.12
    const buildable = (x: number, z: number) => free(x, z) && gentle(x, z)

    // 纵向道路（x 固定）：沿 z 中心线画虚线，两侧路沿与路灯/绿化带
    for (const x of this.roadV) {
      const main = x === 0
      const halfRoad = main ? 4 : 3
      for (let z = -100; z <= 100; z += 6) {
        if (Math.abs(z) < 5 || !gentle(x, z)) continue
        const y = heightAt(x, z) + 0.1
        add('laneV', box, lineMat, x, y, z, 0.12, 0.01, 3)
      }
      for (const side of [-1, 1]) {
        const cx = x + side * (halfRoad + 0.12)
        for (let z = -100; z <= 100; z += 2) {
          if (!gentle(cx, z)) continue
          const y = heightAt(cx, z) + 0.16
          add('curb', box, curbMat, cx, y, z, 0.24, 0.16, 2)
        }
        // 路灯：间隔 22m，立在路沿外侧；相邻路口留出人行空间
        for (let z = -88; z <= 88; z += 22) {
          if (Math.abs(z) < 10) continue
          const px = x + side * (halfRoad + 0.9)
          if (!buildable(px, z)) continue
          const py = heightAt(px, z)
          add('pole', poleGeo, poleMat, px, py + 2.1, z, 1, 4.2, 1)
          add('lamp', lampGeo, lampMat, px, py + 4.3, z, 1, 1, 1)
        }
      }
    }

    // 横向道路（z 固定）：中心线虚线与两侧路沿、路灯
    for (const z of this.roadH) {
      const main = z === 0
      const halfRoad = main ? 4 : 3
      for (let x = -100; x <= 100; x += 6) {
        if (Math.abs(x) < 5 || !gentle(x, z)) continue
        const y = heightAt(x, z) + 0.1
        add('laneH', box, lineMat, x, y, z, 3, 0.01, 0.12)
      }
      for (const side of [-1, 1]) {
        const cz = z + side * (halfRoad + 0.12)
        for (let x = -100; x <= 100; x += 2) {
          if (!gentle(x, cz)) continue
          const y = heightAt(x, cz) + 0.16
          add('curb', box, curbMat, x, y, cz, 2, 0.16, 0.24)
        }
        for (let x = -88; x <= 88; x += 22) {
          if (Math.abs(x) < 10) continue
          const pz = z + side * (halfRoad + 0.9)
          if (!buildable(x, pz)) continue
          const py = heightAt(x, pz)
          add('pole', poleGeo, poleMat, x, py + 2.1, pz, 1, 4.2, 1)
          add('lamp', lampGeo, lampMat, x, py + 4.3, pz, 1, 1, 1)
        }
      }
    }

    // 路口斑马线：主交叉口与次干道交叉口都画，形成可读的城市路口
    for (const rx of this.roadV) {
      for (const rz of this.roadH) {
        const y = heightAt(rx, rz) + 0.1
        const half = rx === 0 || rz === 0 ? 4 : 3
        for (let k = -3; k <= 3; k++) {
          const off = k * 0.8
          // 横道沿 x 跨过纵向道路；斑马线条沿 z 方向排列
          add('crossV', box, lineMat, rx + off, y, rz - half - 0.6, 0.42, 0.01, 1.1)
          add('crossV', box, lineMat, rx + off, y, rz + half + 0.6, 0.42, 0.01, 1.1)
          // 横道沿 z 跨过横向道路
          add('crossH', box, lineMat, rx - half - 0.6, y, rz + off, 1.1, 0.01, 0.42)
          add('crossH', box, lineMat, rx + half + 0.6, y, rz + off, 1.1, 0.01, 0.42)
        }
      }
    }

    // 中央主干道两侧绿化带：矮灌木球 + 细树干，避开路口与点位
    for (const side of [-1, 1]) {
      const gx = side * 6.6
      for (let z = -88; z <= 88; z += 9) {
        if (Math.abs(z) < 12 || !buildable(gx, z)) continue
        const gy = heightAt(gx, z)
        add('hedge', hedgeGeo, hedgeMat, gx, gy + 0.62, z, 1, 1, 1)
        add('hedgeTrunk', poleGeo, trunkMat, gx, gy + 0.28, z, 1, 0.55, 1)
      }
    }

    buckets.forEach((bucket) => {
      const inst = new THREE.InstancedMesh(bucket.geometry, bucket.material, bucket.matrices.length)
      bucket.matrices.forEach((mx, i) => inst.setMatrixAt(i, mx))
      inst.instanceMatrix.needsUpdate = true
      inst.receiveShadow = true
      inst.name = `street-${buckets.size}`
      this.scene.add(inst)
    })
  }

  /** 距道路中心线过近（含路宽与退让）则视为在路面上，供建筑/树木避让 */
  private nearRoad(x: number, z: number): boolean {
    for (const rx of this.roadV) if (Math.abs(x - rx) < 5) return true
    for (const rz of this.roadH) if (Math.abs(z - rz) < 5) return true
    return false
  }

  /** 双坡屋顶单位几何：宽沿 x、屋脊沿 z，底面 y=0、脊高 y=1 */
  private makeGableRoofGeometry(): THREE.BufferGeometry {
    const v = [
      // 前三角（法线 -z）
      -0.5, 0, -0.5, 0, 1, -0.5, 0.5, 0, -0.5,
      // 后三角（法线 +z）
      0.5, 0, 0.5, 0, 1, 0.5, -0.5, 0, 0.5,
      // 左坡（法线 -x/+y）
      -0.5, 0, -0.5, -0.5, 0, 0.5, 0, 1, 0.5,
      -0.5, 0, -0.5, 0, 1, 0.5, 0, 1, -0.5,
      // 右坡（法线 +x/+y）
      0.5, 0, -0.5, 0, 1, -0.5, 0, 1, 0.5,
      0.5, 0, -0.5, 0, 1, 0.5, 0.5, 0, 0.5,
      // 底面
      -0.5, 0, -0.5, 0.5, 0, -0.5, 0.5, 0, 0.5,
      -0.5, 0, -0.5, 0.5, 0, 0.5, -0.5, 0, 0.5,
    ]
    const g = new THREE.BufferGeometry()
    g.setAttribute('position', new THREE.Float32BufferAttribute(v, 3))
    g.computeVertexNormals()
    return g
  }

  /** 四坡攒尖屋顶单位几何：底面 1×1、高 1，方形边与坐标轴对齐 */
  private makeHipRoofGeometry(): THREE.BufferGeometry {
    // ConeGeometry 四个径向顶点呈菱形；半径 √2/2 + 旋转 45° 后恰好成为边长 1 的正方形
    return new THREE.ConeGeometry(Math.SQRT1_2, 1, 4).rotateY(Math.PI / 4)
  }

  private buildCityBlocks() {
    // 城市墙面配色板：暖米黄 / 砖红棕 / 青灰 / 浅棕 / 灰蓝 / 淡粉灰
    const palette = ['#c9b79c', '#b58a7a', '#9fb4b8', '#a89a86', '#8fa3bd', '#c2a9b0']
    const wallMats = palette.map(
      (c) => new THREE.MeshStandardMaterial({ map: wallTexture(c, 1, 2), roughness: 0.9 }),
    )
    const baseMat = new THREE.MeshStandardMaterial({ color: 0x9aa2ab, roughness: 1 })
    const flatRoofMat = new THREE.MeshStandardMaterial({ color: 0x59616d, roughness: 0.95 })
    const gableRoofMat = new THREE.MeshStandardMaterial({ color: 0x7d5b48, roughness: 0.95 })
    const hipRoofMat = new THREE.MeshStandardMaterial({ color: 0xa8543f, roughness: 0.9 })
    const equipmentMat = new THREE.MeshStandardMaterial({ color: 0x7b8491, roughness: 0.8, metalness: 0.2 })
    const bandMat = new THREE.MeshStandardMaterial({ color: 0xd8dde3, roughness: 0.85 })

    let seed = 7
    const rand = () => {
      seed = (seed * 9301 + 49297) % 233280
      return seed / 233280
    }

    type BuildingKind = 'office' | 'residential' | 'traditional'
    const candidates: {
      x: number; z: number; y: number; h: number; w: number; d: number
      matIdx: number; kind: BuildingKind
    }[] = []
    for (let i = 0; i < 88; i++) {
      const x = (rand() - 0.5) * 180
      const z = (rand() - 0.5) * 180
      if (this.nearRoad(x, z)) continue
      if (this.nearSpot(x, z)) continue
      if (this.nearLandmark(x, z)) continue

      // 片区划分：影视城周边走古建坡顶，中心走办公 flat roof，外围走低层住宅坡顶
      const nearFilm = Math.hypot(x + 15, z - 35) < 26
      const center = Math.hypot(x, z) < 42
      const kind: BuildingKind = nearFilm ? 'traditional' : center || rand() < 0.3 ? 'office' : 'residential'
      const h =
        kind === 'office' ? 8 + rand() * 11 :
        kind === 'traditional' ? 4 + rand() * 3 :
        3 + rand() * 5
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
        x, z, y: heightAt(x, z), h, w, d,
        matIdx: Math.floor(rand() * wallMats.length),
        kind,
      })
    }

    // 所有部件按「几何 + 材质」归入 bucket，一次 InstancedMesh 画完同类部件，
    // draw call 上限约 12 组（6 墙面 + 基座 + 三类屋顶 + 设备 + 腰线）。
    const boxGeo = new THREE.BoxGeometry(1, 1, 1)
    const gableGeo = this.makeGableRoofGeometry()
    const hipGeo = this.makeHipRoofGeometry()
    const buckets = new Map<string, {
      geometry: THREE.BufferGeometry
      material: THREE.Material
      matrices: THREE.Matrix4[]
    }>()
    const q = new THREE.Quaternion()
    const v = new THREE.Vector3()
    const sc = new THREE.Vector3()
    const addPart = (
      key: string, geometry: THREE.BufferGeometry, material: THREE.Material,
      px: number, py: number, pz: number, sx: number, sy: number, sz: number,
    ) => {
      let bucket = buckets.get(key)
      if (!bucket) {
        bucket = { geometry, material, matrices: [] }
        buckets.set(key, bucket)
      }
      v.set(px, py, pz)
      sc.set(sx, sy, sz)
      bucket.matrices.push(new THREE.Matrix4().compose(v, q, sc))
    }

    for (const b of candidates) {
      const { x, y, z, h, w, d, kind, matIdx } = b
      // 主体
      addPart(`wall-${matIdx}`, boxGeo, wallMats[matIdx], x, y + h / 2, z, w, h, d)
      // 勒脚基座：略宽于主体，消除楼体与地面的接缝
      addPart('base', boxGeo, baseMat, x, y + 0.18, z, w + 0.5, 0.36, d + 0.5)
      if (kind === 'office') {
        // 平屋顶挑檐 + 屋顶设备房
        addPart('flatRoof', boxGeo, flatRoofMat, x, y + h + 0.16, z, w + 0.6, 0.32, d + 0.6)
        addPart('equipment', boxGeo, equipmentMat, x + w * 0.18, y + h + 0.62, z - d * 0.18, w * 0.3, 0.6, d * 0.3)
        // 高层加一道腰线，打破整块方盒轮廓
        if (h > 12) addPart('band', boxGeo, bandMat, x, y + h * 0.55, z, w + 0.18, 0.16, d + 0.18)
      } else if (kind === 'traditional') {
        // 古建片区：红色攒尖屋顶，影视城周边形成可视化轮廓
        addPart('hipRoof', hipGeo, hipRoofMat, x, y + h, z, w + 1.2, 1.6, d + 1.2)
        addPart('base', boxGeo, baseMat, x, y + h + 1.6, z, w * 0.45, 0.25, d * 0.45)
      } else {
        // 低层住宅：双坡瓦顶
        addPart('gableRoof', gableGeo, gableRoofMat, x, y + h, z, w + 0.7, 1.2, d + 0.7)
      }
      this.buildings.push({ x, z, halfW: w / 2, halfD: d / 2 })
      this.obstacles.push({
        x, z, radius: Math.max(w, d) / 2 + 0.4, halfW: w / 2, halfD: d / 2,
      })
    }

    buckets.forEach((bucket, key) => {
      const inst = new THREE.InstancedMesh(bucket.geometry, bucket.material, bucket.matrices.length)
      bucket.matrices.forEach((matrix, i) => inst.setMatrixAt(i, matrix))
      inst.castShadow = this.profile.shadows
      inst.receiveShadow = true
      inst.instanceMatrix.needsUpdate = true
      inst.name = `city-${key}`
      this.scene.add(inst)
      // 建筑各部件均参与相机遮挡射线检测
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

  /**
   * 山坡植被与岩石：只在高度 > 2.5 的山地撒点，避开点位/建筑/道路，
   * 针叶树+阔叶树+灰岩三类用实例化批量绘制，给山脉补上体积感。
   */
  private buildMountainProps() {
    let seed = 9137
    const rand = () => {
      seed = (seed * 9301 + 49297) % 233280
      return seed / 233280
    }
    const coniferMat = new THREE.MeshStandardMaterial({ color: 0x2f6b43, roughness: 1 })
    const broadleafMat = new THREE.MeshStandardMaterial({ color: 0x488a52, roughness: 1 })
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x8a8d86, roughness: 1 })
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5b4128, roughness: 1 })
    const coneGeo = new THREE.ConeGeometry(0.9, 2.6, 7)
    const leafGeo = new THREE.SphereGeometry(1.0, 7, 6)
    const rockGeo = new THREE.DodecahedronGeometry(0.85, 0)
    const trunkGeo = new THREE.CylinderGeometry(0.16, 0.22, 1.0, 6)

    const buckets = new Map<string, { geo: THREE.BufferGeometry, mat: THREE.Material, mx: THREE.Matrix4[] }>()
    const q = new THREE.Quaternion()
    const v = new THREE.Vector3()
    const sc = new THREE.Vector3()
    const add = (key: string, geo: THREE.BufferGeometry, mat: THREE.Material,
      x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw = 0) => {
      let b = buckets.get(key)
      if (!b) { b = { geo, mat, mx: [] }; buckets.set(key, b) }
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw)
      v.set(x, y, z)
      sc.set(sx, sy, sz)
      b.mx.push(new THREE.Matrix4().compose(v, q, sc))
    }

    for (let i = 0; i < 900; i++) {
      const x = (rand() - 0.5) * 200
      const z = (rand() - 0.5) * 200
      const y = heightAt(x, z)
      if (y < 2.5) continue
      if (this.nearSpot(x, z) || this.nearLandmark(x, z) || this.nearRoad(x, z)) continue
      const nearBuilding = this.buildings.some(
        (b) => Math.abs(x - b.x) < b.halfW + 2 && Math.abs(z - b.z) < b.halfD + 2,
      )
      if (nearBuilding) continue
      const s = 0.7 + rand() * 0.9
      const yaw = rand() * Math.PI * 2
      const kind = rand()
      if (kind < 0.45) {
        // 针叶林：树干 + 两层锥冠
        add('mtTrunk', trunkGeo, trunkMat, x, y + 0.5 * s, z, s, s, s)
        add('mtConifer', coneGeo, coniferMat, x, y + 2.0 * s, z, s, s, s)
        add('mtConiferTop', coneGeo, coniferMat, x, y + 2.9 * s, z, s * 0.65, s * 0.7, s * 0.65)
      } else if (kind < 0.78) {
        // 阔叶树：树干 + 球冠
        add('mtTrunk', trunkGeo, trunkMat, x, y + 0.5 * s, z, s, s, s)
        add('mtBroad', leafGeo, broadleafMat, x, y + 1.8 * s, z, s, s * 0.9, s)
      } else {
        // 岩石：随机旋转的灰岩块，高海拔更多
        add('mtRock', rockGeo, rockMat, x, y + 0.35 * s, z, s * 1.2, s * 0.7, s, yaw)
      }
    }

    buckets.forEach((b, key) => {
      if (b.mx.length === 0) return
      const inst = new THREE.InstancedMesh(b.geo, b.mat, b.mx.length)
      b.mx.forEach((mx, i) => inst.setMatrixAt(i, mx))
      inst.instanceMatrix.needsUpdate = true
      inst.castShadow = this.profile.shadows
      inst.receiveShadow = true
      inst.name = `mountain-${key}`
      this.scene.add(inst)
      this.occluders.push(inst as unknown as THREE.Mesh)
    })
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
      this.landmarkHolders.push({ holder, x, z })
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
    const rawUrl = `${ASSET_DIRS.landmarkModels}/${spot.id}.glb`
    this.landmarkLoader.load(
      compressedModelUrl(rawUrl),
      (gltf) => {
        const root = gltf.scene
        this.landmarkCache.set(spot.id, root)
        attach(root)
      },
      undefined,
      () => {
        // 压缩产物失败：回退原始 GLB；仍失败保留占位
        const compressed = compressedModelUrl(rawUrl)
        if (compressed !== modelUrl(rawUrl)) {
          this.landmarkLoader.load(modelUrl(rawUrl), (gltf) => {
            const root = gltf.scene
            this.landmarkCache.set(spot.id, root)
            attach(root)
          }, undefined, () => console.warn('[landmark] GLB fallback to placeholder:', spot.id))
        } else {
          console.warn('[landmark] GLB fallback to placeholder:', spot.id)
        }
      },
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

  /** 城市沙盘：抬高展台 + 微缩路网/水系/建筑群/地标，作为与景点同级的模块 */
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

    // 展台顶面：浅色底盘 + 边框，让沙盘读起来像一块实体模型
    const deck = new THREE.Mesh(
      new THREE.BoxGeometry(24.4, 0.12, 24.4),
      new THREE.MeshStandardMaterial({ color: 0x9fb0bd, roughness: 0.95 }),
    )
    deck.position.y = 1.02
    deck.receiveShadow = true
    group.add(deck)

    const TOP = 1.12 // 展台可用顶面高度
    const boxGeo = new THREE.BoxGeometry(1, 1, 1)
    const buckets = new Map<string, { geo: THREE.BufferGeometry, mat: THREE.Material, mx: THREE.Matrix4[] }>()
    const q = new THREE.Quaternion()
    const v = new THREE.Vector3()
    const sc = new THREE.Vector3()
    const add = (key: string, geo: THREE.BufferGeometry, mat: THREE.Material,
      px: number, py: number, pz: number, sx: number, sy: number, sz: number, yaw = 0) => {
      let b = buckets.get(key)
      if (!b) { b = { geo, mat, mx: [] }; buckets.set(key, b) }
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw)
      v.set(px, py, pz)
      sc.set(sx, sy, sz)
      b.mx.push(new THREE.Matrix4().compose(v, q, sc))
    }

    let seed = 5
    const rand = () => {
      seed = (seed * 9301 + 49297) % 233280
      return seed / 233280
    }

    // 主次路网：三横三竖，主干道更宽，路口留白
    const roadMat = new THREE.MeshStandardMaterial({ color: 0x4d5866, roughness: 1 })
    const lineMat = new THREE.MeshBasicMaterial({ color: 0xe6e0c8 })
    for (const i of [-1, 0, 1]) {
      const w = i === 0 ? 1.5 : 0.8
      add('roadV', boxGeo, roadMat, i * 7, TOP + 0.01, 0, w, 0.02, 23)
      add('roadH', boxGeo, roadMat, 0, TOP + 0.01, i * 7, 23, 0.02, w)
      if (i !== 0) {
        add('laneV', boxGeo, lineMat, i * 7, TOP + 0.03, 0, 0.05, 0.01, 0.7)
        add('laneH', boxGeo, lineMat, 0, TOP + 0.03, i * 7, 0.7, 0.01, 0.05)
      }
    }

    // 水系：一条斜穿沙盘的河流，用细长浅蓝体块 + 两岸绿化表达
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x4f9fc7, roughness: 0.35, metalness: 0.15, transparent: true, opacity: 0.9,
    })
    const bankMat = new THREE.MeshStandardMaterial({ color: 0x4f8050, roughness: 1 })
    for (let i = -10; i <= 10; i++) {
      const wx = i * 1.05
      const wz = 9 - i * 0.85
      add('river', boxGeo, waterMat, wx, TOP + 0.015, wz, 1.5, 0.02, 1.5)
      if (i % 2 === 0) {
        add('bank', boxGeo, bankMat, wx + 1.0, TOP + 0.02, wz + 1.0, 0.7, 0.04, 0.7)
      }
    }

    // 微缩建筑群：4×4 街区，中心高、外围低；按高度分三色，屋顶色深一档
    const mids = [
      new THREE.MeshStandardMaterial({ color: 0x9fc0d4, roughness: 0.9 }),
      new THREE.MeshStandardMaterial({ color: 0xc3cbd2, roughness: 0.9 }),
      new THREE.MeshStandardMaterial({ color: 0xd9cbb4, roughness: 0.9 }),
    ]
    const roofMat = new THREE.MeshStandardMaterial({ color: 0x5c6b7a, roughness: 0.9 })
    for (let i = 0; i < 36; i++) {
      const gx = i % 6
      const gz = Math.floor(i / 6)
      const mx = -10 + gx * 4 + (rand() - 0.5) * 0.8
      const mz = -10 + gz * 4 + (rand() - 0.5) * 0.8
      // 跳过路面/河流占位
      if (Math.abs(mx) < 1.2 || Math.abs(mz) < 1.2) continue
      if (Math.abs(mx - mz * 0.81 - 9) < 1.8) continue
      const centerBias = 1 - Math.min(1, Math.hypot(mx, mz) / 13)
      const h = 0.5 + rand() * 0.7 + centerBias * 2.2
      const w = 1.1 + rand() * 0.9
      const d = 1.1 + rand() * 0.9
      const idx = h > 2.2 ? 0 : h > 1.3 ? 1 : 2
      add(`mini-${idx}`, boxGeo, mids[idx], mx, TOP + h / 2, mz, w, h, d)
      add('miniRoof', boxGeo, roofMat, mx, TOP + h + 0.04, mz, w + 0.12, 0.08, d + 0.12)
    }

    // 微缩地标散布：电视塔/穹顶/塔楼/山形四类，给沙盘可读的地标感
    const towerMat = new THREE.MeshStandardMaterial({ color: 0x4ea1ff, roughness: 0.6 })
    const domeMat = new THREE.MeshStandardMaterial({ color: 0xffd166, roughness: 0.6 })
    const peakMat = new THREE.MeshStandardMaterial({ color: 0x52d98a, roughness: 0.9 })
    const miniSpots: [number, number, number][] = [
      [-8, -8, 0], [7, -7, 1], [-6, 7, 2], [8, 8, 0], [0, -9, 1],
    ]
    const cylGeo = new THREE.CylinderGeometry(0.16, 0.26, 1, 8)
    const coneGeo = new THREE.ConeGeometry(0.55, 1.2, 6)
    const domeGeo = new THREE.SphereGeometry(0.5, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2)
    miniSpots.forEach(([sx, sz, kind]) => {
      if (kind === 0) {
        add('miniTower', cylGeo, towerMat, sx, TOP + 1.5, sz, 1, 3, 1)
        add('miniTowerTop', coneGeo, towerMat, sx, TOP + 3.3, sz, 0.4, 0.7, 0.4)
      } else if (kind === 1) {
        add('miniDomeBase', boxGeo, domeMat, sx, TOP + 0.3, sz, 1.4, 0.6, 1.4)
        add('miniDome', domeGeo, domeMat, sx, TOP + 0.6, sz, 1, 1, 1)
      } else {
        add('miniPeak', coneGeo, peakMat, sx, TOP + 0.8, sz, 1.1, 1.6, 1.1)
      }
    })

    buckets.forEach((b, key) => {
      if (b.mx.length === 0) return
      const inst = new THREE.InstancedMesh(b.geo, b.mat, b.mx.length)
      b.mx.forEach((mx, i) => inst.setMatrixAt(i, mx))
      inst.instanceMatrix.needsUpdate = true
      inst.castShadow = this.profile.shadows
      inst.receiveShadow = true
      inst.name = `sandtable-${key}`
      group.add(inst)
    })

    // 沙盘标题牌
    const label = this.makeLabelSprite(spot.name, 15, '#4ea1ff', 0.016)
    label.position.set(0, 6.4, 0)
    group.add(label)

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
  /** 按颜色+发光强度缓存地标微缩模型材质，避免 44 个地标重复创建 */
  private lmMat(color: number, emissive = 0, roughness = 0.85): THREE.MeshStandardMaterial {
    const key = `${color}-${emissive}-${roughness}`
    let mat = this.lmMatCache.get(key)
    if (!mat) {
      mat = new THREE.MeshStandardMaterial({
        color,
        emissive: emissive || color,
        emissiveIntensity: emissive ? 0.28 : 0,
        roughness,
        metalness: color === 0xe8e2d5 || color === 0xb9c2cc ? 0 : 0.15,
      })
      this.lmMatCache.set(key, mat)
    }
    return mat
  }

  /**
   * 地标建筑化：每个点位不再只是通用图标，而是按类别+ID 派生的差异化微缩建筑。
   * 城市地标→电视塔/双子楼/穹顶馆/观景塔；山水→山体+亭；人文古建→殿宇/塔/牌坊；
   * 红色工业→烟囱+厂房/井架；文旅园区→摩天轮/拱门/亭阁/旋转木马。
   * 返回建筑顶面高度，供图标与标签抬到模型上方。
   */
  private buildLandmarkModel(
    group: THREE.Group,
    landmark: LandmarkConfig,
    color: number,
  ): number {
    const stone = this.lmMat(0xe8e2d5)
    const dark = this.lmMat(0x536173)
    const glass = this.lmMat(0x7fa8c9, 0, 0.35)
    const accent = this.lmMat(color, color)
    const copper = this.lmMat(0xb9773f)
    const white = this.lmMat(0xf5f3ee)
    const red = this.lmMat(0xb5433a)

    let top = 0
    const pick = (mesh: THREE.Mesh) => {
      mesh.castShadow = true
      mesh.userData.landmarkId = landmark.id
      group.add(mesh)
      this.pickables.push(mesh)
      return mesh
    }
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material) =>
      pick(new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)).translateX(x).translateY(y).translateZ(z) as THREE.Mesh
    const cyl = (
      rt: number, rb: number, h: number, x: number, y: number, z: number,
      mat: THREE.Material, seg = 10,
    ) => pick(new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), mat))
      .translateX(x).translateY(y).translateZ(z) as THREE.Mesh
    const cone = (r: number, h: number, x: number, y: number, z: number, mat: THREE.Material, seg = 8) =>
      pick(new THREE.Mesh(new THREE.ConeGeometry(r, h, seg), mat))
        .translateX(x).translateY(y).translateZ(z) as THREE.Mesh
    const sphere = (r: number, x: number, y: number, z: number, mat: THREE.Material) =>
      pick(new THREE.Mesh(new THREE.SphereGeometry(r, 10, 8), mat))
        .translateX(x).translateY(y).translateZ(z) as THREE.Mesh
    const torus = (r: number, tube: number, x: number, y: number, z: number, mat: THREE.Material) =>
      pick(new THREE.Mesh(new THREE.TorusGeometry(r, tube, 8, 20), mat))
        .translateX(x).translateY(y).translateZ(z) as THREE.Mesh

    // 以 id 做稳定变体：同一类别的 44 个点位不会长成一个样
    let hash = 0
    for (let i = 0; i < landmark.id.length; i++) hash = (hash * 31 + landmark.id.charCodeAt(i)) >>> 0
    const v = hash % 4

    if (landmark.category === '城市地标') {
      if (v === 0) {
        // 电视塔：锥筒塔身 + 观光球 + 天线
        cyl(0.22, 0.5, 3.6, 0, 1.8, 0, stone, 12)
        sphere(0.55, 0, 3.55, 0, accent)
        cyl(0.06, 0.1, 1.1, 0, 4.35, 0, dark, 6)
        top = 4.9
      } else if (v === 1) {
        // 双子楼：两栋玻璃塔 + 连廊
        box(0.85, 3.6, 0.85, -0.7, 1.8, 0, glass)
        box(0.85, 3.0, 0.85, 0.7, 1.5, 0, glass)
        box(1.9, 0.16, 0.5, 0, 2.7, 0, accent)
        box(1.4, 0.3, 1.4, 0, 0.15, 0, stone)
        top = 3.7
      } else if (v === 2) {
        // 穹顶馆：宽基座 + 半球穹顶 + 台阶
        box(2.0, 0.75, 1.5, 0, 0.38, 0, stone)
        box(2.3, 0.16, 1.8, 0, 0.08, 0, accent)
        const dome = pick(new THREE.Mesh(new THREE.SphereGeometry(0.9, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), copper))
        dome.position.y = 0.75
        top = 1.7
      } else {
        // 观景塔：方形塔身逐层收分 + 顶亭
        box(1.1, 1.7, 1.1, 0, 0.85, 0, stone)
        box(0.85, 1.2, 0.85, 0, 2.25, 0, stone)
        box(1.3, 0.14, 1.3, 0, 2.9, 0, accent)
        cone(0.85, 0.85, 0, 3.35, 0, copper, 4)
        top = 3.8
      }
    } else if (landmark.category === '山水景区') {
      // 主峰 + 次峰 + 峰顶积雪 + 山亭
      cone(1.35, 3.0, -0.4, 1.5, 0.2, stone, 7)
      cone(0.95, 2.1, 0.8, 1.05, -0.3, dark, 7)
      cone(0.5, 0.65, -0.4, 2.65, 0.2, white, 7)
      box(0.7, 0.5, 0.7, 0.8, 2.35, -0.3, copper)
      cone(0.75, 0.55, 0.8, 2.85, -0.3, accent, 4)
      top = 3.1
    } else if (landmark.category === '人文古建') {
      if (v === 0 || v === 3) {
        // 多层宝塔：3 层收分塔身 + 挑檐 + 塔刹
        box(1.5, 0.35, 1.5, 0, 0.18, 0, stone)
        const tierH = 0.82
        for (let i = 0; i < 3; i++) {
          const w = 1.05 - i * 0.2
          const y = 0.35 + i * tierH
          box(w, tierH * 0.72, w, 0, y + tierH * 0.36, 0, red)
          const eave = new THREE.Mesh(new THREE.ConeGeometry(w * 0.95, 0.36, 4), copper)
          eave.rotation.y = Math.PI / 4
          eave.position.y = y + tierH * 0.72
          pick(eave)
        }
        cyl(0.05, 0.09, 0.65, 0, 3.35, 0, accent, 6)
        top = 3.7
      } else if (v === 1) {
        // 大殿：台基 + 立柱 + 重檐庑殿
        box(2.0, 0.4, 1.5, 0, 0.2, 0, stone)
        box(1.6, 0.85, 1.15, 0, 0.82, 0, red)
        for (const sx of [-0.7, 0.7]) for (const sz of [-0.48, 0.48]) {
          cyl(0.07, 0.07, 0.9, sx, 0.85, sz, copper, 6)
        }
        const roof = new THREE.Mesh(new THREE.ConeGeometry(1.4, 0.7, 4), dark)
        roof.rotation.y = Math.PI / 4
        roof.position.y = 1.6
        pick(roof)
        top = 2.0
      } else {
        // 牌坊：双柱 + 横梁 + 檐顶
        for (const sx of [-0.85, 0.85]) cyl(0.11, 0.13, 2.1, sx, 1.05, 0, red, 8)
        box(2.2, 0.28, 0.34, 0, 1.75, 0, copper)
        box(2.5, 0.16, 0.5, 0, 2.25, 0, accent)
        top = 2.35
      }
    } else if (landmark.category === '红色工业') {
      if (v % 2 === 0) {
        // 厂房 + 双烟囱
        box(2.1, 1.15, 1.5, 0, 0.58, 0, stone)
        box(2.3, 0.14, 1.7, 0, 1.22, 0, dark)
        cyl(0.16, 0.22, 2.3, -0.7, 1.15, 0.4, red, 10).translateY(1.15)
        cyl(0.16, 0.22, 1.8, 0.6, 0.9, -0.3, red, 10).translateY(0.9)
        top = 2.3
      } else {
        // 矿井井架 + 滑轮 + 矿车
        for (const sx of [-0.55, 0.55]) {
          const leg = cyl(0.05, 0.08, 2.6, sx, 1.3, 0, dark, 6)
          leg.rotation.z = sx > 0 ? -0.18 : 0.18
        }
        torus(0.34, 0.08, 0, 2.65, 0, accent).rotation.y = Math.PI / 2
        box(0.7, 0.4, 0.5, 0, 0.2, 0.1, copper)
        top = 3.0
      }
    } else {
      // 文旅园区
      if (v === 0) {
        // 摩天轮：轮圈 + 中心轴 + 支架 + 吊舱
        torus(1.15, 0.07, 0, 1.75, 0, accent)
        cyl(0.06, 0.06, 0.3, 0, 1.75, 0, dark, 8).rotation.x = Math.PI / 2
        for (const sx of [-0.4, 0.4]) {
          const leg = cyl(0.05, 0.07, 1.9, sx, 0.95, 0, stone, 6)
          leg.rotation.z = sx > 0 ? -0.2 : 0.2
        }
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2
          sphere(0.13, Math.sin(a) * 1.15, 1.75 + Math.cos(a) * 1.15, 0, i % 2 ? red : copper)
        }
        top = 3.0
      } else if (v === 1) {
        // 拱门：双柱 + 弧形拱
        for (const sx of [-1.0, 1.0]) box(0.3, 2.0, 0.35, sx, 1.0, 0, stone)
        const arch = new THREE.Mesh(new THREE.TorusGeometry(1.0, 0.14, 8, 18, Math.PI), accent)
        arch.position.y = 2.0
        pick(arch)
        top = 3.15
      } else if (v === 2) {
        // 亭阁：四柱 + 攒尖顶
        for (const sx of [-0.6, 0.6]) for (const sz of [-0.6, 0.6]) {
          cyl(0.06, 0.07, 1.25, sx, 0.63, sz, red, 6)
        }
        box(1.5, 0.14, 1.5, 0, 1.32, 0, copper)
        const roof = new THREE.Mesh(new THREE.ConeGeometry(1.15, 0.9, 4), accent)
        roof.rotation.y = Math.PI / 4
        roof.position.y = 1.85
        pick(roof)
        top = 2.3
      } else {
        // 旋转木马：圆台 + 顶棚 + 立柱
        cyl(1.0, 1.1, 0.25, 0, 0.13, 0, stone, 14)
        cyl(0.06, 0.06, 1.5, 0, 0.9, 0, accent, 8)
        const canopy = new THREE.Mesh(new THREE.ConeGeometry(1.15, 0.65, 12), red)
        canopy.position.y = 1.8
        pick(canopy)
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2
          cyl(0.04, 0.04, 1.0, Math.sin(a) * 0.75, 0.75, Math.cos(a) * 0.75, copper, 6)
        }
        top = 2.15
      }
    }

    // 底部圆形基座：把微缩建筑与地面光环统一成"展台"观感
    cyl(1.45, 1.5, 0.12, 0, 0.02, 0, dark, 20)
    return top
  }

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

    // 微缩建筑本体：让 44 个地标在主地图呈现可辨识轮廓，顶部图标只作色标。
    const modelTop = this.buildLandmarkModel(group, landmark, color)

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
    label.position.set(0, modelTop + 1.05, 0)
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

  /**
   * 按玩家距离控制主地图地标 GLB 克隆显隐：走远隐藏精细模型（占位标记保留），
   * 走近恢复；几何仍在共享缓存，不做卸载，避免来回加载抖动。
   */
  updateLandmarkProximity(px: number, pz: number) {
    const maxD2 = SCENE_SETTINGS.landmark.hideDistance * SCENE_SETTINGS.landmark.hideDistance
    for (const { holder, x, z } of this.landmarkHolders) {
      const near = (px - x) * (px - x) + (pz - z) * (pz - z) <= maxD2
      holder.children.forEach((c) => {
        if (c.userData.sharedAsset) c.visible = near
      })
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
    // 从 DOM 移除画布：返回选角后不应留下旧场景画布在背景里继续占位
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement)
    }
  }

  get bound() {
    return BOUND
  }
}
