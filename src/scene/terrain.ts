/**
 * 统一地形高度采样模块。
 * 道路、建筑、树木、水面、点位标记、沙盘、玩家落点都必须调用 heightAt(x,z)
 * 贴合同一高度函数，避免悬空 / 穿地。
 *
 * 纯数学实现，不依赖 three，便于场景与角色两侧复用。
 */

interface Hill {
  x: number
  z: number
  /** 山丘最高抬升（米） */
  amp: number
  /** 高斯影响半径 */
  sigma: number
}

/** 对应山水类点位的隆起山体 */
const HILLS: Hill[] = [
  { x: -60, z: 50, amp: 10, sigma: 18 }, // 云台山
  { x: -70, z: -10, amp: 9, sigma: 16 }, // 神农山
  { x: 10, z: -55, amp: 6, sigma: 14 }, // 缝山针
  { x: -40, z: -60, amp: 5, sigma: 18 }, // 青天河沿岸山体
]

/** 城市核心压平半径：内部高度趋近 0，保证主干道与建筑片区平整 */
const FLAT_RADIUS = 32
/** 从压平区过渡到自然起伏区的外半径 */
const BLEND_RADIUS = 52

function gauss(x: number, z: number, h: Hill): number {
  const dx = x - h.x
  const dz = z - h.z
  return h.amp * Math.exp(-(dx * dx + dz * dz) / (2 * h.sigma * h.sigma))
}

function smoothstep(a: number, b: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** 采样局部坐标 (x,z) 处的地表高度（米） */
export function heightAt(x: number, z: number): number {
  // 缓坡细噪声，制造自然起伏
  let h =
    1.1 * Math.sin(x * 0.03) * Math.cos(z * 0.027) +
    0.7 * Math.sin(x * 0.011 + z * 0.013)

  for (const hill of HILLS) h += gauss(x, z, hill)

  // 到场景中心距离：城市片区压平，外围保留地形起伏
  const d = Math.hypot(x, z)
  const flat = smoothstep(FLAT_RADIUS, BLEND_RADIUS, d)
  h *= flat

  // 限制最低高度，避免地表陷到路面以下
  return Math.max(-0.5, h)
}
