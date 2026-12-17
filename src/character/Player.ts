import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import type { CharacterConfig } from '../config/characters'
import { compressedModelUrl, modelUrl, ASSET_DIRS } from '../config/assets'
import { debugLog } from '../util/debug'

const MOVE_SPEED = 3.2
const RUN_MULTIPLIER = 1.7
// 动画剪辑自身对应的位移速度（米/秒），用于换算播放倍率
const WALK_ANIM_SPEED = 2.5
const RUN_ANIM_SPEED = 4.6
const CAM_DISTANCE = 7.5
const MIN_DISTANCE = 2.6
const MAX_DISTANCE = 14
const EYE_HEIGHT = 1.7
const PLAYER_RADIUS = 0.5
const JUMP_SPEED = 9
const GRAVITY = 22
/** 俯仰钳制：第三人称略留上限，避免机位贴地/穿头 */
const PITCH_MAX = 1.35
const PITCH_MIN = -1.2
/** 脚底相对地表的补偿；地面网格加密后直接贴地，不再额外抬升，避免悬空 */
const FOOT_LIFT = 0
/** MC 原生两档视角：第一人称 / 后背第三人称 */
type ViewMode = 'first' | 'back'

// 程序化人物固定配色
const SKIN_COLOR = 0xf2c9a0
const HAIR_COLOR = 0x3a2a20
const SHOE_COLOR = 0x2b2b2b

export interface Obstacle {
  x: number
  z: number
  radius: number
  /** 方块建筑的包围半宽/半深；缺失时按圆形障碍处理 */
  halfW?: number
  halfD?: number
}

/** 动画剪辑名归一化：兼容 idle/idle/walk/walking/run/running/jump/jumping 等导出命名 */
function normalizeClipName(name: string): string {
  const n = name.toLowerCase().trim()
  if (/(idle|stand|static|wait)/.test(n)) return 'idle'
  if (/(^walk|walking|stroll)/.test(n)) return 'walk'
  if (/(run|running|sprint)/.test(n)) return 'run'
  if (/(jump|jumping|hop|leap)/.test(n)) return 'jump'
  return n
}

export class Player {
  group: THREE.Group
  private keys = new Set<string>()
  private yaw = 0
  private pitch = 0.15
  private dragging = false
  private lastX = 0
  private lastY = 0
  private crosshair!: THREE.Group
  /** 相机遮挡检测复用射线 */
  private camRay = new THREE.Raycaster()

  // 程序化人物部件
  private parts: THREE.Object3D[] = []
  private torso!: THREE.Mesh
  private head!: THREE.Mesh
  private armL!: THREE.Mesh
  private armR!: THREE.Mesh
  private legL!: THREE.Mesh
  private legR!: THREE.Mesh
  private pack!: THREE.Mesh
  private walkPhase = 0
  private jumpRequested = false
  /** 第一人称可见手臂（相机子节点，仅 first 档显示） */
  private fpArms!: THREE.Group
  private fpArmL!: THREE.Group
  private fpArmR!: THREE.Group
  /** 加载成功后的 GLB 模型根节点；未加载或失败时为 null，使用程序化占位 */
  private glbRoot: THREE.Object3D | null = null
  private useGlb = false
  /** 实例是否已 dispose；异步 GLB 回调据此丢弃过期结果 */
  private disposed = false
  /** GLB 骨骼动画混合器；模型无骨骼动画时为 null，走程序化占位动画 */
  private mixer: THREE.AnimationMixer | null = null
  private clips: Record<string, THREE.AnimationClip> = {}
  private currentAnim = ''
  private currentAction: THREE.AnimationAction | null = null

  // 跳跃物理
  private vy = 0
  private yOffset = 0
  private onGround = true
  // MC 原生两档视角
  private view: ViewMode = 'back'
  /** 第三人称观察距离（滚轮调节） */
  private camDistance = CAM_DISTANCE
  /** 相机平滑跟随目标位置；切档/瞬移时由本帧目标初始化，避免机位跳变 */
  private camTarget = new THREE.Vector3()
  /** 是否已有上一帧相机位置（首帧/切档后初始化用） */
  private camSeeded = false
  /** 相机视角锁定：锁定后鼠标/触摸不再环视，相机追尾角色后背 */
  cameraLocked = false
  /** 俯瞰模式下隐藏地面方向箭头 */
  private overviewHidden = false
  /** 子地图/弹层打开时关闭角色移动输入，避免按键残留 */
  private inputEnabled = true
  // 触屏摇杆：x 右移、y 前移
  private joy = new THREE.Vector2(0, 0)
  private joyId: number | null = null
  private lookId: number | null = null
  /** 双指捏合：第二指 id 与上一次两指间距 */
  private pinchId: number | null = null
  private pinchDist = 0
  private joyCenter = { x: 0, y: 0 }
  private joyKnob?: HTMLElement
  /** 是否触屏设备：触屏时常驻显示固定底盘摇杆 */
  private isTouch = false
  /** 调试：本帧碰撞推回次数、上一帧移动向量 */
  private pushCount = 0
  private lastMove = new THREE.Vector3()

  constructor(
    private config: CharacterConfig,
    private heightFn: (x: number, z: number) => number,
  ) {
    this.group = new THREE.Group()
    this.buildCharacter()
    this.buildCrosshair()
    this.buildFirstPersonArms()
    this.group.rotation.y = this.yaw
    this.joyKnob = document.getElementById('joy-knob') ?? undefined
    this.bindInput()
    this.loadModel()
  }

  /** 触屏跳跃键入口：仅在地面时接受，避免落地后排队自动起跳 */
  public requestJump() {
    if (this.onGround) this.jumpRequested = true
  }

  /** 开关角色移动输入；关闭时清空残留按键与摇杆，避免退出子地图后角色自行移动 */
  public setInputEnabled(enabled: boolean) {
    this.inputEnabled = enabled
    if (!enabled) this.clearKeys()
  }

  /** 清空当前按下的移动键与摇杆向量 */
  public clearKeys() {
    this.keys.clear()
    this.jumpRequested = false
    this.joy.set(0, 0)
    this.updateKnob()
  }

  /** 异步加载 GLB 角色模型；成功后替换程序化占位，失败则先回退原件、再回退占位 */
  private loadModel() {
    const loader = new GLTFLoader()
    const rawUrl = `${ASSET_DIRS.models}/${this.config.id}.glb`
    loader.load(
      compressedModelUrl(rawUrl),
      (gltf) => {
        if (this.disposed) return
        const root = gltf.scene
        this.fitModel(root)
        for (const p of this.parts) this.group.remove(p)
        this.glbRoot = root
        this.group.add(root)
        this.useGlb = true
        // 骨骼动画：收集 idle/walk/run/jump 剪辑；无动画则 mixer 保持 null，走程序化降级
        this.clips = {}
        gltf.animations.forEach((clip) => {
          this.clips[normalizeClipName(clip.name)] = clip
        })
        if (Object.keys(this.clips).length > 0) {
          this.mixer = new THREE.AnimationMixer(root)
        }
        debugLog('[player] GLB loaded:', this.config.id, 'animations:', gltf.animations.length)
      },
      undefined,
      () => {
        // 压缩产物缺失/失败：尝试原始 GLB；仍失败保留程序化占位
        const compressed = compressedModelUrl(rawUrl)
        if (compressed !== modelUrl(rawUrl)) {
          loader.load(modelUrl(rawUrl), () => {}, undefined, () => {
            this.useGlb = false
            console.warn('[player] GLB fallback to placeholder:', this.config.id)
          })
        } else {
          this.useGlb = false
          console.warn('[player] GLB fallback to placeholder:', this.config.id)
        }
      },
    )
  }

  /** 把模型缩放到目标身高并将脚底对齐到 y=0；绕 Y 校正朝向，使脸朝前进方向、背包在背后 */
  private fitModel(root: THREE.Object3D, targetHeight = 2.3) {
    const box = new THREE.Box3().setFromObject(root)
    const size = box.getSize(new THREE.Vector3())
    if (size.y > 1e-5) {
      root.scale.setScalar(targetHeight / size.y)
    }
    root.rotation.y = Math.PI
    const box2 = new THREE.Box3().setFromObject(root)
    root.position.y -= box2.min.y
  }

  /**
   * 程序化拼装低多边形卡通人物（脚底为原点，总高约 2.3）。
   * 上衣用 config.color，裤子/配饰用 config.accent；肤色/头发/鞋为固定色。
   */
  private buildCharacter() {
    const clothMat = new THREE.MeshStandardMaterial({ color: this.config.color, roughness: 0.8 })
    const accentMat = new THREE.MeshStandardMaterial({ color: this.config.accent, roughness: 0.8 })
    const skinMat = new THREE.MeshStandardMaterial({ color: SKIN_COLOR, roughness: 0.85 })
    const hairMat = new THREE.MeshStandardMaterial({ color: HAIR_COLOR, roughness: 0.9 })
    const shoeMat = new THREE.MeshStandardMaterial({ color: SHOE_COLOR, roughness: 0.9 })

    // 躯干（上衣）
    this.torso = new THREE.Mesh(new THREE.BoxGeometry(0.86, 0.82, 0.52), clothMat)
    this.torso.position.y = 1.18
    this.torso.castShadow = true
    this.group.add(this.torso)

    // 头 + 头发 + 眼睛
    this.head = new THREE.Mesh(new THREE.SphereGeometry(0.36, 14, 12), skinMat)
    this.head.position.y = 1.98
    this.head.castShadow = true
    this.group.add(this.head)

    const hairGeo = new THREE.SphereGeometry(0.38, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2)
    const hair = new THREE.Mesh(hairGeo, hairMat)
    hair.position.y = 2.0
    this.group.add(hair)

    const eyeGeo = new THREE.SphereGeometry(0.045, 8, 8)
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0x1a1a1a })
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat)
    eyeL.position.set(-0.13, 2.0, 0.31)
    const eyeR = new THREE.Mesh(eyeGeo, eyeMat)
    eyeR.position.set(0.13, 2.0, 0.31)
    this.group.add(eyeL, eyeR)

    // 手臂：几何上移使枢轴在肩部，便于前后摆动
    const armGeo = new THREE.BoxGeometry(0.2, 0.7, 0.22)
    armGeo.translate(0, -0.35, 0)
    this.armL = new THREE.Mesh(armGeo, clothMat)
    this.armL.position.set(-0.55, 1.5, 0)
    this.armL.castShadow = true
    this.armR = new THREE.Mesh(armGeo, clothMat)
    this.armR.position.set(0.55, 1.5, 0)
    this.armR.castShadow = true
    this.group.add(this.armL, this.armR)

    // 腿：几何上移使枢轴在髋部
    const legGeo = new THREE.BoxGeometry(0.22, 0.72, 0.26)
    legGeo.translate(0, -0.36, 0)
    this.legL = new THREE.Mesh(legGeo, accentMat)
    this.legL.position.set(-0.22, 0.72, 0)
    this.legL.castShadow = true
    this.legR = new THREE.Mesh(legGeo, accentMat)
    this.legR.position.set(0.22, 0.72, 0)
    this.legR.castShadow = true
    this.group.add(this.legL, this.legR)

    // 鞋
    const shoeGeo = new THREE.BoxGeometry(0.24, 0.14, 0.34)
    const shoeL = new THREE.Mesh(shoeGeo, shoeMat)
    shoeL.position.set(-0.22, 0.07, 0.04)
    const shoeR = new THREE.Mesh(shoeGeo, shoeMat)
    shoeR.position.set(0.22, 0.07, 0.04)
    this.group.add(shoeL, shoeR)

    // 背包（贴背部，z 负侧）
    this.pack = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.7, 0.28), accentMat)
    this.pack.position.set(0, 1.2, -0.42)
    this.pack.castShadow = true
    this.group.add(this.pack)

    this.parts = [
      this.torso, this.head, hair, eyeL, eyeR,
      this.armL, this.armR, this.legL, this.legR,
      shoeL, shoeR, this.pack,
    ]
  }

  /** 地面前进方向箭头：与人物保持一段距离，随朝向指示前方方向 */
  private buildCrosshair() {
    const g = new THREE.Group()
    const mat = new THREE.MeshBasicMaterial({ color: 0xffd166 })
    // 箭杆
    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.05, 0.9), mat)
    shaft.position.z = -0.05
    // 箭头：四棱锥绕 X 转 90°，锥尖朝 +Z 前进方向，压扁贴地
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.3, 0.5, 4), mat)
    head.rotation.x = Math.PI / 2
    head.scale.z = 0.3
    head.position.z = 0.55
    g.add(shaft, head)
    // 贴在角色脚边前方的地面上，指示前进朝向
    g.position.set(0, 0.05, 0.9)
    this.crosshair = g
    this.group.add(g)
  }

  /** 第一人称手臂：作为相机子节点挂在视野下方两侧，仅第一人称显示 */
  private buildFirstPersonArms() {
    const cloth = new THREE.MeshStandardMaterial({ color: this.config.color, roughness: 0.85 })
    const skin = new THREE.MeshStandardMaterial({ color: SKIN_COLOR, roughness: 0.85 })
    const mk = (side: number) => {
      const arm = new THREE.Group()
      const fore = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.52, 0.17), cloth)
      fore.position.y = -0.16
      const hand = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.14, 0.16), skin)
      hand.position.y = -0.5
      arm.add(fore, hand)
      arm.position.set(0.26 * side, -0.26, -0.62)
      arm.rotation.x = 0.35
      return arm
    }
    this.fpArmL = mk(-1)
    this.fpArmR = mk(1)
    this.fpArms = new THREE.Group()
    this.fpArms.add(this.fpArmL, this.fpArmR)
    this.fpArms.visible = false
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (!this.inputEnabled) return
    const el = e.target as HTMLElement | null
    if (el && typeof el.closest === 'function' && el.closest('button, input, a, textarea, select')) return
    this.keys.add(e.code)
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault()
  }
  private onKeyUp = (e: KeyboardEvent) => this.keys.delete(e.code)
  private onMouseDown = (e: MouseEvent) => {
    if ((e.target as HTMLElement).tagName === 'CANVAS') {
      this.dragging = true
      this.lastX = e.clientX
      this.lastY = e.clientY
    }
  }
  private onMouseUp = () => {
    this.dragging = false
  }
  private onMouseMove = (e: MouseEvent) => {
    if (!this.dragging || this.cameraLocked) return
    const dx = e.clientX - this.lastX
    const dy = e.clientY - this.lastY
    this.lastX = e.clientX
    this.lastY = e.clientY
    this.yaw -= dx * 0.005
    this.pitch = THREE.MathUtils.clamp(this.pitch - dy * 0.003, PITCH_MIN, PITCH_MAX)
  }

  /** 触摸是否落在需要点击的 UI 上：是则不拦截默认行为，否则列表/按钮点不动 */
  private isUiTouch(target: EventTarget | null): boolean {
    const el = target as HTMLElement | null
    if (!el || typeof el.closest !== 'function') return false
    return !!el.closest(
      '#spot-list, #info-panel, #settings-menu, #hud .actions, #submap, .screen, #rotate-hint, #btn-jump',
    )
  }

  private onTouchStart = (e: TouchEvent) => {
    if (this.isUiTouch(e.target)) return
    e.preventDefault()
    const split = window.innerWidth * 0.45
    for (const t of Array.from(e.changedTouches)) {
      if (t.clientX < split) {
        if (this.joyId === null) {
          this.joyId = t.identifier
        }
      } else if (this.lookId === null) {
        this.lookId = t.identifier
        this.lastX = t.clientX
        this.lastY = t.clientY
      }
    }
    // 双指捏合：环视指之外的第二指作为捏合指，记录初始两指间距
    if (this.lookId !== null && this.pinchId === null) {
      const other = Array.from(e.touches).find((t) => t.identifier !== this.lookId)
      if (other) {
        this.pinchId = other.identifier
        this.pinchDist = this.touchPairDistance(this.lookId, this.pinchId, e.touches)
      }
    }
  }

  private onTouchMove = (e: TouchEvent) => {
    if (this.isUiTouch(e.target)) return
    e.preventDefault()
    // 双指捏合优先：两指都在时按间距差调节观察距离，不再环视
    if (this.pinchId !== null && this.view !== 'first') {
      const dist = this.touchPairDistance(this.lookId, this.pinchId, e.touches)
      if (this.pinchDist > 1e-3 && dist > 1e-3) {
        this.camDistance = THREE.MathUtils.clamp(
          this.camDistance + (dist - this.pinchDist) * 0.03,
          MIN_DISTANCE,
          MAX_DISTANCE,
        )
      }
      this.pinchDist = dist
      return
    }
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === this.joyId) {
        const dx = t.clientX - this.joyCenter.x
        const dy = t.clientY - this.joyCenter.y
        const R = 40
        const len = Math.hypot(dx, dy)
        const k = len > R ? R / len : 1
        this.joy.set((dx * k) / R, -(dy * k) / R)
        this.updateKnob()
      } else if (t.identifier === this.lookId) {
        if (this.cameraLocked) continue
        const dx = t.clientX - this.lastX
        const dy = t.clientY - this.lastY
        this.lastX = t.clientX
        this.lastY = t.clientY
        this.yaw -= dx * 0.005
        this.pitch = THREE.MathUtils.clamp(this.pitch - dy * 0.003, PITCH_MIN, PITCH_MAX)
      }
    }
  }

  private onTouchEnd = (e: TouchEvent) => {
    for (const t of Array.from(e.changedTouches)) {
      if (t.identifier === this.joyId) {
        this.joyId = null
        this.joy.set(0, 0)
        this.updateKnob()
      } else if (t.identifier === this.lookId) {
        this.lookId = null
      } else if (t.identifier === this.pinchId) {
        this.pinchId = null
        this.pinchDist = 0
      }
    }
  }

  /** 取两个触点的平面间距；任一缺失返回 0 */
  private touchPairDistance(a: number | null, b: number | null, touches: TouchList): number {
    if (a === null || b === null) return 0
    const ta = Array.from(touches).find((t) => t.identifier === a)
    const tb = Array.from(touches).find((t) => t.identifier === b)
    if (!ta || !tb) return 0
    return Math.hypot(ta.clientX - tb.clientX, ta.clientY - tb.clientY)
  }

  /** 滚轮：后背第三人称拉近/推远观察距离 */
  private onWheel = (e: WheelEvent) => {
    if (this.view === 'first') return
    this.camDistance = THREE.MathUtils.clamp(
      this.camDistance + e.deltaY * 0.01,
      MIN_DISTANCE,
      MAX_DISTANCE,
    )
  }

  /** 触屏检测：以粗指针为准，避免精确鼠标设备上报的触点数误判；触屏时常驻左下角固定底盘摇杆 */
  private setupJoystick() {
    this.isTouch =
      window.matchMedia('(pointer: coarse)').matches ||
      (navigator.maxTouchPoints > 0 && 'ontouchstart' in window)
    const pad = document.getElementById('joystick')
    if (!this.isTouch || !pad) return
    pad.style.display = 'block'
    const rect = pad.getBoundingClientRect()
    this.joyCenter = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  }

  /** 按摇杆向量更新旋钮位置（底盘固定不随触点移动） */
  private updateKnob() {
    if (!this.joyKnob) return
    const R = 40
    this.joyKnob.style.transform = `translate(${this.joy.x * R}px, ${-this.joy.y * R}px)`
  }

  /** 窗口旋转/尺寸变化后重算固定底盘中心 */
  private recalcJoyCenter = () => {
    const pad = document.getElementById('joystick')
    if (!this.isTouch || !pad) return
    const rect = pad.getBoundingClientRect()
    this.joyCenter = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  }

  private bindInput() {
    this.setupJoystick()
    window.addEventListener('keydown', this.onKeyDown)
    window.addEventListener('keyup', this.onKeyUp)
    window.addEventListener('mousedown', this.onMouseDown)
    window.addEventListener('mouseup', this.onMouseUp)
    window.addEventListener('mousemove', this.onMouseMove)
    window.addEventListener('touchstart', this.onTouchStart, { passive: false })
    window.addEventListener('touchmove', this.onTouchMove, { passive: false })
    window.addEventListener('touchend', this.onTouchEnd)
    window.addEventListener('touchcancel', this.onTouchEnd)
    window.addEventListener('wheel', this.onWheel, { passive: true })
    window.addEventListener('resize', this.recalcJoyCenter)
  }

  get position(): THREE.Vector3 {
    return this.group.position
  }

  /** 当前朝向（只读，供小地图绘制方向） */
  get heading(): number {
    return this.yaw
  }

  /** 调试 HUD 数据：按键集合、坐标、朝向、移动向量、碰撞推回次数 */
  getDebugInfo() {    return {
      keys: [...this.keys],
      x: this.group.position.x,
      y: this.group.position.y,
      z: this.group.position.z,
      yaw: this.yaw,
      pitch: this.pitch,
      moveX: this.lastMove.x,
      moveZ: this.lastMove.z,
      pushCount: this.pushCount,
      onGround: this.onGround,
      view: this.view,
      firstPerson: this.view === 'first',
      camDistance: this.camDistance,
      cameraLocked: this.cameraLocked,
    }
  }

  update(dt: number, camera: THREE.PerspectiveCamera, bound: number, obstacles: Obstacle[] = [], occluders: THREE.Object3D[] = []) {
    this.pushCount = 0
    // 视角锁定：相机 yaw 追尾角色朝向，不响应自由环视
    if (this.cameraLocked) {
      this.yaw = this.lerpAngle(this.yaw, this.group.rotation.y, 0.2)
    }
    const forward = new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw))
    // 左右基准取相机视线方向：第三人称背拍时相机朝 +forward 看，
    // 世界 +X 在屏幕上是“左”，直接用 (cos,-sin) 会导致左右镜像。
    const camDir = new THREE.Vector3()
    camera.getWorldDirection(camDir)
    camDir.y = 0
    const right = camDir.lengthSq() > 1e-6
      ? new THREE.Vector3().crossVectors(camDir.normalize(), new THREE.Vector3(0, 1, 0)).normalize()
      : new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw))

    const move = new THREE.Vector3()
    const kUp = this.keys.has('KeyW') || this.keys.has('ArrowUp')
    const kDown = this.keys.has('KeyS') || this.keys.has('ArrowDown')
    const kLeft = this.keys.has('KeyA') || this.keys.has('ArrowLeft')
    const kRight = this.keys.has('KeyD') || this.keys.has('ArrowRight')
    if (kUp) move.add(forward)
    if (kDown) move.sub(forward)
    if (kLeft) move.sub(right)
    if (kRight) move.add(right)
    // 触屏摇杆叠加方向
    move.addScaledVector(right, this.joy.x)
    move.addScaledVector(forward, this.joy.y)

    const moving = move.lengthSq() > 0
    this.lastMove.copy(move)
    const running = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight')
    const speed = MOVE_SPEED * (running ? RUN_MULTIPLIER : 1)

    if (moving) {
      move.normalize().multiplyScalar(speed * dt)
      this.group.position.add(move)
      this.group.position.x = THREE.MathUtils.clamp(this.group.position.x, -bound, bound)
      this.group.position.z = THREE.MathUtils.clamp(this.group.position.z, -bound, bound)
      // 朝向平滑转向移动方向
      const targetYaw = Math.atan2(move.x, move.z)
      this.group.rotation.y = this.lerpAngle(this.group.rotation.y, targetYaw, 0.15)
    }

    this.resolveCollisions(obstacles)

    // 跳跃物理：起跳后受重力回落，落到地形高度即停止
    if ((this.keys.has('Space') || this.jumpRequested) && this.onGround) {
      this.vy = JUMP_SPEED
      this.onGround = false
      this.jumpRequested = false
    }
    this.vy -= GRAVITY * dt
    this.yOffset += this.vy * dt
    const baseY = this.heightFn(this.group.position.x, this.group.position.z)
    if (this.yOffset <= 0) {
      this.yOffset = 0
      this.vy = 0
      this.onGround = true
    }
    this.group.position.y = baseY + FOOT_LIFT + this.yOffset

    // 地面箭头对齐前方点地形高度，坡面处不陷入地下
    const ax = this.group.position.x + forward.x * 0.9
    const az = this.group.position.z + forward.z * 0.9
    this.crosshair.position.y = this.heightFn(ax, az) + 0.06 - this.group.position.y

    const animState: 'idle' | 'walk' | 'run' | 'jump' = !this.onGround
      ? 'jump'
      : moving
        ? running ? 'run' : 'walk'
        : 'idle'
    this.updateAnimation(animState, moving, running, dt)

    // 视线方向（含俯仰）；水平前向 forward 用于移动与机位环绕
    const lookDir = new THREE.Vector3(
      Math.sin(this.yaw) * Math.cos(this.pitch),
      Math.sin(this.pitch),
      Math.cos(this.yaw) * Math.cos(this.pitch),
    )

    // 帧率无关的平滑系数
    const fpT = 1 - Math.exp(-10 * dt)
    const tpsT = 1 - Math.exp(-12 * dt)
    // 切换档位 / 首帧时直接把目标与相机钉到本帧机位，避免跨档机位跳变
    if (!this.camSeeded) {
      const seed = this.view === 'first'
        ? this.group.position.clone().setY(this.group.position.y + EYE_HEIGHT)
        : this.desiredCameraPos(forward, occluders)
      this.camTarget.copy(seed)
      camera.position.copy(this.camTarget)
      this.camSeeded = true
    }

    if (this.view === 'first') {
      // 第一人称：相机在眼部，视线沿 yaw/pitch 方向
      const eye = this.group.position.clone()
      eye.y += EYE_HEIGHT
      // 地形下限保护：避免下坡/俯仰时机位陷入地面
      eye.y = Math.max(eye.y, this.heightFn(eye.x, eye.z) + 0.5)
      this.camTarget.copy(eye)
      camera.position.lerp(this.camTarget, fpT)
      camera.lookAt(eye.clone().add(lookDir))
      // 挂第一人称手臂到相机，走路轻微摆动
      if (this.fpArms.parent !== camera) camera.add(this.fpArms)
      this.fpArms.visible = true
      const swing = moving ? Math.sin(this.walkPhase) * 0.1 : 0
      this.fpArmR.rotation.x = 0.3 + swing
      this.fpArmL.rotation.x = 0.3 - swing
    } else {
      this.fpArms.visible = false
      // 第三人称后背机位：沿视线水平反方向后撤，俯仰决定抬高/下压
      const desired = this.desiredCameraPos(forward, occluders)
      this.camTarget.copy(desired)
      camera.position.lerp(this.camTarget, tpsT)
      // 看向角色身体中心
      const target = this.group.position.clone()
      target.y += 1.4
      camera.lookAt(target)
    }

    // 第一人称 / 俯瞰下隐藏地面方向箭头；自身部件仅第一人称隐藏
    const visible = this.view !== 'first'
    for (const p of this.parts) p.visible = visible
    if (this.glbRoot) this.glbRoot.visible = visible
    this.crosshair.visible = visible && !this.overviewHidden
  }

  /** 动画状态：idle 待机动画 / walk 步行 / run 奔跑 / jump 腾空 */
  private updateAnimation(state: 'idle' | 'walk' | 'run' | 'jump', moving: boolean, running: boolean, dt: number) {
    // 有骨骼动画剪辑：mixer 状态机 crossFade 切换，关闭根运动由角色控制器驱动位移
    if (this.mixer) {
      const name = this.clips[state] ? state : this.clips.idle ? 'idle' : state
      const clip = this.clips[name]
      if (!clip) {
        // 期望状态缺失：兜底回退到静态模型，避免 mixer 卡在空动作
        this.mixer = null
        this.currentAction = null
        this.currentAnim = ''
        return
      }
      if (this.currentAnim !== name) {
        const next = this.mixer.clipAction(clip)
        if (this.currentAction) this.currentAction.fadeOut(0.18)
        // 跳跃只播一次；其余循环
        next.setLoop(name === 'jump' ? THREE.LoopOnce : THREE.LoopRepeat, name === 'jump' ? 1 : Infinity)
        next.clampWhenFinished = name === 'jump'
        next.timeScale = this.clipRate(name, running)
        next.reset().fadeIn(0.18).play()
        this.currentAction = next
        this.currentAnim = name
      }
      if (this.currentAction) this.currentAction.timeScale = this.clipRate(name, running)
      this.mixer.update(dt)
      return
    }
    // 无骨骼：程序化占位四态动画；静态 GLB 则只做根节点上下起伏降级
    if (this.useGlb) {
      this.walkPhase += dt * (running ? 11 : 7)
      if (this.glbRoot) {
        const bob = moving ? Math.abs(Math.sin(this.walkPhase)) * 0.06 : 0
        this.glbRoot.position.y = bob
      }
      return
    }
    this.animatePlaceholder(state, moving, running, dt)
  }

  /** 按实际移动速度换算动画播放倍率，让步频与位移匹配，减少脚底打滑 */
  private clipRate(name: string, running: boolean): number {
    if (name !== 'walk' && name !== 'run') return 1
    const speed = MOVE_SPEED * (running ? RUN_MULTIPLIER : 1)
    const base = name === 'run' ? RUN_ANIM_SPEED : WALK_ANIM_SPEED
    return THREE.MathUtils.clamp(speed / base, 0.8, 1.6)
  }

  /** 程序化占位四态：摆臂摆腿 / 待机呼吸 / 腾空收腿；静止平滑回正 */
  private animatePlaceholder(state: 'idle' | 'walk' | 'run' | 'jump', moving: boolean, running: boolean, dt: number) {
    const k = Math.min(1, dt * 10)
    if (state === 'jump') {
      // 腾空：双腿微收前抬，双臂上抬外展
      this.legL.rotation.x = THREE.MathUtils.lerp(this.legL.rotation.x, -0.5, k)
      this.legR.rotation.x = THREE.MathUtils.lerp(this.legR.rotation.x, -0.35, k)
      this.armL.rotation.x = THREE.MathUtils.lerp(this.armL.rotation.x, -0.9, k)
      this.armR.rotation.x = THREE.MathUtils.lerp(this.armR.rotation.x, -0.9, k)
      return
    }
    if (moving) {
      const swing = running ? 0.55 : 0.38
      const freq = running ? 11 : 7
      this.walkPhase += dt * freq
      const s = Math.sin(this.walkPhase)
      this.armL.rotation.x = s * swing
      this.armR.rotation.x = -s * swing
      this.legL.rotation.x = -s * swing
      this.legR.rotation.x = s * swing
      this.torso.position.y = 1.18 + Math.abs(Math.cos(this.walkPhase)) * 0.05
      this.torso.rotation.x = running ? 0.12 : 0
    } else {
      // 待机：回正 + 轻微呼吸起伏
      this.walkPhase += dt * 2
      const breath = Math.sin(this.walkPhase) * 0.02
      this.armL.rotation.x = THREE.MathUtils.lerp(this.armL.rotation.x, 0, k)
      this.armR.rotation.x = THREE.MathUtils.lerp(this.armR.rotation.x, 0, k)
      this.legL.rotation.x = THREE.MathUtils.lerp(this.legL.rotation.x, 0, k)
      this.legR.rotation.x = THREE.MathUtils.lerp(this.legR.rotation.x, 0, k)
      this.torso.position.y = THREE.MathUtils.lerp(this.torso.position.y, 1.18 + breath, k)
      this.torso.rotation.x = THREE.MathUtils.lerp(this.torso.rotation.x, 0, k)
    }
  }

  /**
   * 计算后背第三人称目标机位：沿水平后视方向后撤 camDistance，俯仰决定机位高度。
   * 带眼部→机位遮挡射线避让（被建筑/树/沙盘挡住时拉近到遮挡点前留缓冲），
   * 并做地形下限保护，避免下坡/俯仰穿地。
   */
  private desiredCameraPos(
    forward: THREE.Vector3,
    occluders: THREE.Object3D[],
  ): THREE.Vector3 {
    // 后视水平向量：与水平前向相反
    const back = forward.clone().multiplyScalar(-1)
    const horiz = back.multiplyScalar(this.camDistance * Math.cos(this.pitch))
    const desired = this.group.position.clone().add(horiz)
    desired.y += 1.35 + Math.sin(this.pitch) * this.camDistance * 0.45

    // 遮挡避让：从眼部到目标机位做射线，中途被挡住时拉近到遮挡点前
    const eye = this.group.position.clone()
    eye.y += 1.6
    const rayDir = desired.clone().sub(eye)
    const camDist = rayDir.length()
    if (camDist > 1e-4) {
      rayDir.normalize()
      this.camRay.set(eye, rayDir)
      this.camRay.far = camDist
      const hits = this.camRay.intersectObjects(occluders, false)
      if (hits.length > 0) {
        // 留 0.55m 缓冲贴在遮挡面前；最低不低于眼部后方 1.1m，避免贴脸穿模
        desired.copy(eye).addScaledVector(rayDir, Math.max(1.1, hits[0].distance - 0.55))
      }
    }
    // 地形下限保护：相机机位不得低于地表
    const camGround = this.heightFn(desired.x, desired.z)
    desired.y = Math.max(desired.y, camGround + 0.35)
    return desired
  }

  /** MC 原生两档循环：第一人称 ↔ 后背第三人称，返回当前档位 */
  cycleView(): ViewMode {
    this.view = this.view === 'first' ? 'back' : 'first'
    // 切档后下一帧重新钉机位，避免跨档机位跳变
    this.camSeeded = false
    return this.view
  }

  /** 当前视角档位（供外部读取/调试） */
  getView(): ViewMode {
    return this.view
  }

  /** 兼容旧调用：是否第一人称 */
  get firstPerson(): boolean {
    return this.view === 'first'
  }

  /** 切换相机视角锁定，返回当前是否锁定 */
  toggleCameraLock(): boolean {
    this.cameraLocked = !this.cameraLocked
    return this.cameraLocked
  }

  /** 俯瞰模式下隐藏地面方向箭头；回到漫游时恢复（受第一人称隐藏规则约束） */
  setOverviewHidden(hidden: boolean) {
    this.overviewHidden = hidden
    this.crosshair.visible = !hidden && this.view !== 'first'
  }

  /** 障碍推回：方块建筑按 AABB 推出，其余按圆形推出，避免穿模 */
  private resolveCollisions(obstacles: Obstacle[]) {
    const pos = this.group.position
    for (const o of obstacles) {
      if (o.halfW !== undefined && o.halfD !== undefined) {
        // 近似 AABB：比较 x/z 两向穿透量，沿穿透更小的轴推出
        const px = pos.x - o.x
        const pz = pos.z - o.z
        const overlapX = o.halfW + PLAYER_RADIUS - Math.abs(px)
        const overlapZ = o.halfD + PLAYER_RADIUS - Math.abs(pz)
        if (overlapX <= 0 || overlapZ <= 0) continue
        if (overlapX < overlapZ) {
          pos.x = o.x + (px >= 0 ? 1 : -1) * (o.halfW + PLAYER_RADIUS)
        } else {
          pos.z = o.z + (pz >= 0 ? 1 : -1) * (o.halfD + PLAYER_RADIUS)
        }
        this.pushCount++
        continue
      }
      const dx = pos.x - o.x
      const dz = pos.z - o.z
      const min = o.radius + PLAYER_RADIUS
      const d2 = dx * dx + dz * dz
      if (d2 >= min * min) continue
      if (d2 > 1e-6) {
        const d = Math.sqrt(d2)
        pos.x = o.x + (dx / d) * min
        pos.z = o.z + (dz / d) * min
      } else {
        pos.x = o.x + min
      }
      this.pushCount++
    }
  }

  private lerpAngle(a: number, b: number, t: number): number {
    let diff = (b - a) % (Math.PI * 2)
    if (diff > Math.PI) diff -= Math.PI * 2
    if (diff < -Math.PI) diff += Math.PI * 2
    return a + diff * t
  }

  dispose() {
    this.disposed = true
    window.removeEventListener('keydown', this.onKeyDown)
    window.removeEventListener('keyup', this.onKeyUp)
    window.removeEventListener('mousedown', this.onMouseDown)
    window.removeEventListener('mouseup', this.onMouseUp)
    window.removeEventListener('mousemove', this.onMouseMove)
    window.removeEventListener('touchstart', this.onTouchStart)
    window.removeEventListener('touchmove', this.onTouchMove)
    window.removeEventListener('touchend', this.onTouchEnd)
    window.removeEventListener('touchcancel', this.onTouchEnd)
    window.removeEventListener('wheel', this.onWheel)
    window.removeEventListener('resize', this.recalcJoyCenter)
    if (this.mixer) {
      this.mixer.stopAllAction()
      this.mixer.uncacheRoot(this.glbRoot ?? this.group)
      this.mixer = null
      this.currentAction = null
    }
    if (this.glbRoot) {
      this.glbRoot.traverse((o) => {
        const mesh = o as THREE.Mesh
        if (mesh.geometry) mesh.geometry.dispose()
        const mat = mesh.material as THREE.Material | THREE.Material[] | undefined
        if (Array.isArray(mat)) mat.forEach((m) => m.dispose())
        else if (mat) mat.dispose()
      })
    }
  }
}
