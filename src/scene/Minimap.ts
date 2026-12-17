/**
 * 2D 导览小地图（方向六）。
 * - 右上 Canvas，按场景局部坐标 [x, z] 等比绘制景点 / 地标点位与玩家位置。
 * - 玩家圆点每帧跟随；点击点位在场景内显示一条指向该点位的指引箭头（直线指向，不做复杂寻路）。
 * - 默认收起为一个按钮，点按展开；独立 HUD 组件，出问题直接移除挂载与 Canvas 即可回退。
 */
import type { SpotConfig } from '../data/spots'
import type { LandmarkConfig } from '../data/landmarks'

/** 场景坐标测绘范围（与点位坐标分布对齐，留出边距） */
const BOUNDS = { minX: -90, maxX: 90, minZ: -90, maxZ: 90 }
const SIZE = 168
const PAD = 14

interface MapMarker {
  id: string
  name: string
  x: number
  z: number
  kind: 'spot' | 'landmark'
}

export class Minimap {
  private canvas: HTMLCanvasElement
  private ctx: CanvasRenderingContext2D
  private markers: MapMarker[] = []
  private playerPos = { x: 0, z: 14 }
  private playerYaw = 0
  private expanded = false
  private target: MapMarker | null = null
  private toggleBtn: HTMLButtonElement
  private onPick: (marker: MapMarker) => void

  constructor(
    private spots: SpotConfig[],
    private landmarks: LandmarkConfig[],
    onPick: (marker: MapMarker) => void,
  ) {
    this.onPick = onPick
    this.canvas = document.createElement('canvas')
    this.canvas.id = 'minimap'
    this.canvas.width = SIZE
    this.canvas.height = SIZE
    this.canvas.style.cssText = 'position:absolute;top:14px;right:16px;width:168px;height:168px;border-radius:12px;background:rgba(14,23,38,.82);border:1px solid rgba(78,161,255,.35);z-index:11;pointer-events:auto;display:none;'
    this.ctx = this.canvas.getContext('2d')!

    this.toggleBtn = document.createElement('button')
    this.toggleBtn.id = 'btn-minimap'
    this.toggleBtn.textContent = '🗺 地图'
    this.toggleBtn.style.cssText = 'position:absolute;top:14px;right:16px;z-index:12;padding:8px 12px;border:none;border-radius:8px;background:#1c2c42cc;color:#e8eef7;cursor:pointer;pointer-events:auto;'

    this.buildMarkers()
    this.bind()
    this.mount()
  }

  private buildMarkers() {
    this.markers = [
      ...this.spots.map((s) => ({ id: s.id, name: s.name, x: s.position[0], z: s.position[1], kind: 'spot' as const })),
      ...this.landmarks.map((l) => ({ id: l.id, name: l.name, x: l.position[0], z: l.position[1], kind: 'landmark' as const })),
    ]
  }

  private mount() {
    const hud = document.getElementById('hud')
    if (!hud) return
    hud.appendChild(this.toggleBtn)
    hud.appendChild(this.canvas)
  }

  private bind() {
    this.toggleBtn.addEventListener('click', () => {
      this.expanded = !this.expanded
      this.canvas.style.display = this.expanded ? 'block' : 'none'
      if (!this.expanded) this.target = null
    })
    this.canvas.addEventListener('click', (e) => {
      const rect = this.canvas.getBoundingClientRect()
      const mx = e.clientX - rect.left
      const my = e.clientY - rect.top
      const hit = this.markers.find((m) => {
        const [sx, sy] = this.toScreen(m.x, m.z)
        return Math.hypot(sx - mx, sy - my) <= 9
      })
      if (hit) {
        this.target = hit
        this.onPick(hit)
      }
    })
  }

  /** 场景坐标 -> Canvas 坐标 */
  private toScreen(x: number, z: number): [number, number] {
    const w = SIZE - PAD * 2
    const h = SIZE - PAD * 2
    const sx = PAD + ((x - BOUNDS.minX) / (BOUNDS.maxX - BOUNDS.minX)) * w
    const sy = PAD + ((z - BOUNDS.minZ) / (BOUNDS.maxZ - BOUNDS.minZ)) * h
    return [sx, sy]
  }

  /** 每帧由 main 注入玩家位置与朝向 */
  update(playerX: number, playerZ: number, yaw: number) {
    this.playerPos = { x: playerX, z: playerZ }
    this.playerYaw = yaw
    if (!this.expanded) return
    this.draw()
  }

  private draw() {
    const ctx = this.ctx
    ctx.clearRect(0, 0, SIZE, SIZE)
    // 底色网格
    ctx.fillStyle = 'rgba(14,23,38,.82)'
    ctx.fillRect(0, 0, SIZE, SIZE)
    ctx.strokeStyle = 'rgba(127,212,255,.12)'
    for (let i = 1; i < 4; i++) {
      const p = (SIZE / 4) * i
      ctx.beginPath(); ctx.moveTo(p, PAD); ctx.lineTo(p, SIZE - PAD); ctx.stroke()
      ctx.beginPath(); ctx.moveTo(PAD, p); ctx.lineTo(SIZE - PAD, p); ctx.stroke()
    }

    // 点位
    for (const m of this.markers) {
      const [sx, sy] = this.toScreen(m.x, m.z)
      ctx.beginPath()
      ctx.arc(sx, sy, m.kind === 'spot' ? 4 : 3, 0, Math.PI * 2)
      ctx.fillStyle = m.kind === 'spot' ? '#4ea1ff' : '#52d98a'
      ctx.fill()
      if (this.target?.id === m.id) {
        ctx.beginPath()
        ctx.arc(sx, sy, 8, 0, Math.PI * 2)
        ctx.strokeStyle = '#ffd166'
        ctx.lineWidth = 1.5
        ctx.stroke()
      }
    }

    // 玩家位置 + 朝向三角
    const [px, py] = this.toScreen(this.playerPos.x, this.playerPos.z)
    ctx.beginPath()
    ctx.arc(px, py, 5, 0, Math.PI * 2)
    ctx.fillStyle = '#ffd166'
    ctx.fill()
    ctx.strokeStyle = '#0e1726'
    ctx.lineWidth = 1
    ctx.stroke()
    // 朝向箭头
    const dirX = Math.sin(this.playerYaw)
    const dirZ = Math.cos(this.playerYaw)
    ctx.beginPath()
    ctx.moveTo(px, py)
    ctx.lineTo(px + dirX * 11, py + dirZ * 11)
    ctx.strokeStyle = '#ffd166'
    ctx.lineWidth = 2
    ctx.stroke()
  }

  /** 清除指引目标 */
  clearTarget() {
    this.target = null
  }
}
