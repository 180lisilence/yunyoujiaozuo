import * as THREE from 'three'
import { CSS2DRenderer, CSS2DObject } from 'three/examples/jsm/renderers/CSS2DRenderer.js'
import { SPOTS, type SpotConfig } from '../data/spots'
import { grassTexture, roadTexture, wallTexture, waterTexture } from '../textures/TextureFactory'
import { heightAt } from './terrain'
import type { Obstacle } from '../character/Player'

const GROUND_SIZE = 220
const BOUND = 100
/** 演示用一昼夜时长（秒） */
const DAY_LENGTH = 120

export type WeatherKind = 'clear' | 'fog'

export class World {
  renderer: THREE.WebGLRenderer
  scene: THREE.Scene
  camera: THREE.PerspectiveCamera
  labelRenderer: CSS2DRenderer

  private container: HTMLElement
  private markers = new Map<string, THREE.Group>()
  private pickables: THREE.Object3D[] = []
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
  /** 子地图三维占位场景；进入时隐藏主场景物件，退出后恢复 */
  private subGroup: THREE.Group | null = null
  private savedVisibility: [THREE.Object3D, boolean][] = []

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

    this.renderer = new THREE.WebGLRenderer({ antialias: true })
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    this.renderer.setSize(container.clientWidth, container.clientHeight)
    this.renderer.shadowMap.enabled = true
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap
    container.appendChild(this.renderer.domElement)

    this.labelRenderer = new CSS2DRenderer()
    this.labelRenderer.setSize(container.clientWidth, container.clientHeight)
    this.labelRenderer.domElement.classList.add('label-layer')
    this.labelRenderer.domElement.style.position = 'absolute'
    this.labelRenderer.domElement.style.top = '0'
    this.labelRenderer.domElement.style.pointerEvents = 'none'
    container.appendChild(this.labelRenderer.domElement)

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

    this.setupLights()
    this.buildGround()
    this.buildRoads()
    this.buildCityBlocks()
    this.buildTrees()
    this.buildWater()
    this.buildLandmarks()
  }

  private setupLights() {
    this.ambient = new THREE.AmbientLight(0xffffff, 0.7)
    this.scene.add(this.ambient)

    // 半球光提亮地面暗部，避免近处草地发黑
    this.hemi = new THREE.HemisphereLight(0xbfd9ff, 0x3a5a3a, 0.5)
    this.scene.add(this.hemi)

    this.sun = new THREE.DirectionalLight(0xfff2dd, 1.1)
    this.sun.castShadow = true
    this.sun.shadow.mapSize.set(1024, 1024)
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
    // 纵向道路贯穿；横向道路在中央交叉口断开为左右两段，避免两片路面叠层 z-fighting
    mkRoad(8, GROUND_SIZE, 0, 0)
    const half = (GROUND_SIZE - 8) / 2
    mkRoad(half, 8, -(4 + half / 2), 0)
    mkRoad(half, 8, 4 + half / 2, 0)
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
    for (let i = 0; i < 46; i++) {
      const x = (rand() - 0.5) * 170
      const z = (rand() - 0.5) * 170
      if (Math.abs(x) < 8 || Math.abs(z) < 8) continue
      if (this.nearSpot(x, z)) continue
      const h = 3 + rand() * 12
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
      const mat = mats[Math.floor(rand() * mats.length)]
      const baseY = heightAt(x, z)
      const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat)
      box.position.set(x, baseY + h / 2, z)
      box.castShadow = true
      box.receiveShadow = true
      this.scene.add(box)
      this.buildings.push({ x, z, halfW, halfD })
      this.obstacles.push({ x, z, radius: Math.max(w, d) / 2 + 0.4, halfW, halfD })
      this.occluders.push(box)
    }
  }

  private buildTrees() {
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x6b4a2b, roughness: 1 })
    const leafMat = new THREE.MeshStandardMaterial({ color: 0x3f7d4a, roughness: 1 })
    let seed = 21
    const rand = () => {
      seed = (seed * 9301 + 49297) % 233280
      return seed / 233280
    }

    const addTree = (x: number, z: number) => {
      if (this.nearSpot(x, z)) return
      // 路口交叉处留空，避免行道树挤在十字路口
      if (Math.abs(x) < 10 && Math.abs(z) < 10) return
      // 避让已落建筑，避免树冠压楼
      const nearBuilding = this.buildings.some(
        (b) => Math.abs(x - b.x) < b.halfW + 1.4 && Math.abs(z - b.z) < b.halfD + 1.4,
      )
      if (nearBuilding) return
      const s = 0.8 + rand() * 0.5
      const baseY = heightAt(x, z)
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.25 * s, 0.35 * s, 1.6 * s, 6), trunkMat)
      trunk.position.set(x, baseY + 0.8 * s, z)
      const leaf = new THREE.Mesh(new THREE.SphereGeometry(1.4 * s, 8, 8), leafMat)
      leaf.position.set(x, baseY + 2.4 * s, z)
      leaf.castShadow = true
      this.scene.add(trunk, leaf)
      this.occluders.push(trunk, leaf)
      this.obstacles.push({ x, z, radius: 0.6 })
    }

    // 沿横路（z=0）与竖路（x=0）两侧成行布置行道树
    const SPAN = 90
    const STEP = 14
    const OFF = 6.5
    for (let p = -SPAN; p <= SPAN; p += STEP) {
      addTree(p, OFF)
      addTree(p, -OFF)
      addTree(OFF, p)
      addTree(-OFF, p)
    }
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
      water.position.set(x, heightAt(x, z) + 0.03, z)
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

  /** 按点位类型补充简化地标体块：电视塔 / 缝山针 / 影视城牌坊 */
  private buildLandmarks() {
    SPOTS.forEach((spot) => {
      const [x, z] = spot.position
      const baseY = heightAt(x, z)
      if (spot.id === 'longyuanhu') this.tvTower(x, z, baseY)
      else if (spot.id === 'fengshanzhen') this.needle(x, z, baseY)
      else if (spot.id === 'filmcity') this.gate(x, z, baseY)
    })
  }

  /** 龙源湖电视塔：塔身 + 观景球 + 天线 */
  private tvTower(x: number, z: number, baseY: number) {
    const mat = new THREE.MeshStandardMaterial({ color: 0x8fa3bd, roughness: 0.8 })
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.6, 9, 8), mat)
    body.position.set(x, baseY + 4.5, z)
    body.castShadow = true
    const ball = new THREE.Mesh(
      new THREE.SphereGeometry(0.9, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0x4ea1ff, roughness: 0.6 }),
    )
    ball.position.set(x, baseY + 9.4, z)
    const antenna = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 2, 6), mat)
    antenna.position.set(x, baseY + 11, z)
    this.scene.add(body, ball, antenna)
  }

  /** 缝山针：倾斜钢针 + 尖顶 */
  private needle(x: number, z: number, baseY: number) {
    const mat = new THREE.MeshStandardMaterial({ color: 0xd8dde3, roughness: 0.5, metalness: 0.3 })
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.2, 7, 6), mat)
    rod.rotation.z = 0.35
    rod.position.set(x, baseY + 3.2, z)
    rod.castShadow = true
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.9, 6), mat)
    tip.position.set(x + 1.1, baseY + 6.6, z)
    this.scene.add(rod, tip)
  }

  /** 影视城牌坊：双柱 + 横梁 */
  private gate(x: number, z: number, baseY: number) {
    const mat = new THREE.MeshStandardMaterial({ color: 0xa8543f, roughness: 0.85 })
    const colL = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.25, 3, 8), mat)
    colL.position.set(x - 1.6, baseY + 1.5, z)
    const colR = colL.clone()
    colR.position.x = x + 1.6
    const beam = new THREE.Mesh(new THREE.BoxGeometry(4.2, 0.6, 0.5), mat)
    beam.position.set(x, baseY + 3, z)
    beam.castShadow = true
    this.scene.add(colL, colR, beam)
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

    const labelDiv = document.createElement('div')
    labelDiv.style.fontSize = '12px'
    labelDiv.style.color = '#e8eef7'
    labelDiv.style.textShadow = '0 1px 3px rgba(0,0,0,.8)'
    labelDiv.textContent = spot.name
    const label = new CSS2DObject(labelDiv)
    label.position.set(0, 3.4, 0)
    group.add(label)

    this.scene.add(group)
    this.markers.set(spot.id, group)
    this.obstacles.push({ x, z, radius: 0.7 })
  }

  getMarker(id: string): THREE.Group | undefined {
    return this.markers.get(id)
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

  /* ---------- 子地图三维占位场景 ---------- */
  /** 进入子地图：隐藏主场景物件，搭建独立占位三维场景并切到子场景机位 */
  showSubMap(spot: SpotConfig) {
    this.hideMainWorld()
    this.subGroup = this.buildSubMap(spot)
    this.scene.add(this.subGroup)
    this.camera.position.set(0, 5, 13)
    this.camera.lookAt(0, 2, 0)
  }

  /** 退出子地图：拆除占位场景并恢复主场景可见性 */
  hideSubMap() {
    if (this.subGroup) {
      this.scene.remove(this.subGroup)
      this.subGroup.traverse((o) => {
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
      new THREE.CircleGeometry(13, 36),
      new THREE.MeshStandardMaterial({ color: 0x3d5a44, roughness: 1 }),
    )
    ground.rotation.x = -Math.PI / 2
    ground.receiveShadow = true
    g.add(ground)

    this.addSubMapLandmark(g, spot)

    // 实景图展示牌
    if (spot.image) {
      const tex = new THREE.TextureLoader().load(spot.image)
      const frame = new THREE.Mesh(
        new THREE.BoxGeometry(6.4, 3.9, 0.15),
        new THREE.MeshStandardMaterial({ color: 0x2a3242, roughness: 0.8 }),
      )
      frame.position.set(0, 3.2, 5)
      const pic = new THREE.Mesh(
        new THREE.PlaneGeometry(6, 3.5),
        new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 }),
      )
      pic.position.set(0, 3.2, 5.09)
      const legMat = new THREE.MeshStandardMaterial({ color: 0x556274 })
      const legL = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 2.4, 6), legMat)
      legL.position.set(-2.6, 1.2, 5)
      const legR = legL.clone()
      legR.position.x = 2.6
      g.add(frame, pic, legL, legR)
    }

    const div = document.createElement('div')
    div.style.fontSize = '16px'
    div.style.color = '#fff'
    div.style.textShadow = '0 1px 4px rgba(0,0,0,.8)'
    div.textContent = spot.name
    const label = new CSS2DObject(div)
    label.position.set(0, 6.2, 0)
    g.add(label)

    return g
  }

  /** 子地图中心占位地标：按点位类别分别用山体 / 湖面 / 牌坊 / 微缩体块群表达 */
  private addSubMapLandmark(g: THREE.Group, spot: SpotConfig) {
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
      g.add(m1, m2)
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
      g.add(lake, isl)
    } else if (cat === '城市地标') {
      const red = new THREE.MeshStandardMaterial({ color: 0xa8543f, roughness: 0.85 })
      const c1 = new THREE.Mesh(new THREE.BoxGeometry(0.5, 3, 0.5), red)
      c1.position.set(-2, 1.5, 0)
      const c2 = c1.clone()
      c2.position.x = 2
      const beam = new THREE.Mesh(new THREE.BoxGeometry(4.5, 0.7, 0.6), red)
      beam.position.y = 3
      g.add(c1, c2, beam)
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
        g.add(b)
      }
    }
  }

  update(dt = 0.016) {
    if (this.autoCycle) this.timeOfDay = (this.timeOfDay + dt / DAY_LENGTH) % 1
    this.applyEnvironment()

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
          Math.sin(bx * 0.5 + t * 1.6) * 0.07 + Math.cos(bz * 0.45 + t * 1.2) * 0.05
        pos.setY(i, w.base[i * 3 + 1] + y)
      }
      pos.needsUpdate = true
      w.geo.computeVertexNormals()
    }
    this.renderer.render(this.scene, this.camera)
    this.labelRenderer.render(this.scene, this.camera)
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
    this.labelRenderer.setSize(w, h)
  }

  /** 释放场景内几何体、材质、贴图并移除标签层与渲染器 */
  dispose() {
    this.scene.traverse((obj) => {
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
    this.labelRenderer.domElement.remove()
    this.renderer.dispose()
  }

  get bound() {
    return BOUND
  }
}
