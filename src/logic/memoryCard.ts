/**
 * 纪念卡绘制增强（方向八）：
 * - 三套配色模板（日间 / 黄昏 / 夜间），Canvas 绘制不同背景与强调色。
 * - 足迹轨迹图：按时间顺序把已打卡/浏览点位连成轨迹线，绘制在卡片地图区域。
 * - 底部统计文案：打卡 N 个景点 / 浏览 M 个地标。
 * 纯绘图函数，不依赖 Three.js；模板选择为可选步骤，缺省走夜间模板（与原固定模板一致）。
 */

/** 卡片模板定义 */
export interface CardTemplate {
  id: 'day' | 'dusk' | 'night'
  label: string
  /** 背景渐变（上 -> 下） */
  bgTop: string
  bgBottom: string
  /** 主标题 / 正文 / 强调色 */
  text: string
  subText: string
  accent: string
  /** 轨迹线颜色 */
  trail: string
}

export const CARD_TEMPLATES: CardTemplate[] = [
  {
    id: 'day',
    label: '日间',
    bgTop: '#cfe6f5',
    bgBottom: '#8fbfe0',
    text: '#10243a',
    subText: '#2c4a63',
    accent: '#1d6fb8',
    trail: '#155e96',
  },
  {
    id: 'dusk',
    label: '黄昏',
    bgTop: '#e8a36b',
    bgBottom: '#7d4a63',
    text: '#fff3e6',
    subText: '#f6d3bd',
    accent: '#ffd166',
    trail: '#ffe0a3',
  },
  {
    id: 'night',
    label: '夜间',
    bgTop: '#1b2f4a',
    bgBottom: '#0e1726',
    text: '#e8eef7',
    subText: '#9fb0c5',
    accent: '#ffd166',
    trail: '#7fd4ff',
  },
]

/** 场景坐标换算范围（与小地图 Minimap 一致） */
const BOUNDS = { minX: -90, maxX: 90, minZ: -90, maxZ: 90 }

/** 卡片内点位：id、名称与场景坐标 */
export interface CardPoint {
  id: string
  name: string
  x: number
  z: number
}

/**
 * 绘制足迹轨迹图。points 按访问时间升序传入；在给定矩形区域内
 * 先画底图网格，再按顺序连线、标点，起点用实心圆、终点用圆环强调。
 */
export function drawTrailMap(
  ctx: CanvasRenderingContext2D,
  points: CardPoint[],
  rect: { x: number; y: number; w: number; h: number },
  accent: string,
  trail: string,
) {
  const { x: rx, y: ry, w, h } = rect
  // 半透明底
  ctx.fillStyle = 'rgba(255,255,255,.06)'
  ctx.fillRect(rx, ry, w, h)

  // 网格线
  ctx.strokeStyle = 'rgba(255,255,255,.10)'
  ctx.lineWidth = 1
  const cols = 4
  const rows = 4
  for (let i = 1; i < cols; i++) {
    const gx = rx + (w * i) / cols
    ctx.beginPath()
    ctx.moveTo(gx, ry)
    ctx.lineTo(gx, ry + h)
    ctx.stroke()
  }
  for (let i = 1; i < rows; i++) {
    const gy = ry + (h * i) / rows
    ctx.beginPath()
    ctx.moveTo(rx, gy)
    ctx.lineTo(rx + w, gy)
    ctx.stroke()
  }

  if (points.length === 0) return

  const toMap = (x: number, z: number): [number, number] => {
    const mx = rx + ((x - BOUNDS.minX) / (BOUNDS.maxX - BOUNDS.minX)) * w
    const my = ry + ((z - BOUNDS.minZ) / (BOUNDS.maxZ - BOUNDS.minZ)) * h
    return [mx, my]
  }

  // 轨迹连线（按时间顺序）
  ctx.strokeStyle = trail
  ctx.lineWidth = 2.5
  ctx.beginPath()
  points.forEach((p, i) => {
    const [px, py] = toMap(p.x, p.z)
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  })
  ctx.stroke()

  // 标点
  points.forEach((p, i) => {
    const [px, py] = toMap(p.x, p.z)
    ctx.beginPath()
    ctx.arc(px, py, i === 0 ? 5 : 4, 0, Math.PI * 2)
    ctx.fillStyle = accent
    ctx.fill()
    if (i === points.length - 1) {
      ctx.beginPath()
      ctx.arc(px, py, 8, 0, Math.PI * 2)
      ctx.strokeStyle = accent
      ctx.lineWidth = 1.5
      ctx.stroke()
    }
  })
}
