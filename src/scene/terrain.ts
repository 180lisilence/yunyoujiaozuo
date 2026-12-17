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

/**
 * 山体由「主峰宽基座 + 尖峰 + 副峰」叠成，形成连绵山脉而非孤立圆丘。
 * 坐标对应山水类点位；城市核心在 heightAt 内压平，不受这里影响。
 */
const HILLS: Hill[] = [
  // 云台山：太行主峰，双尖 + 肩峰
  { x: -60, z: 50, amp: 19, sigma: 20 },
  { x: -63, z: 53, amp: 11, sigma: 8 },
  { x: -44, z: 62, amp: 12, sigma: 11 },
  { x: -76, z: 38, amp: 10, sigma: 10 },
  // 神农山：西侧主脉
  { x: -70, z: -10, amp: 17, sigma: 19 },
  { x: -73, z: -7, amp: 10, sigma: 8 },
  { x: -84, z: -24, amp: 10, sigma: 10 },
  { x: -55, z: -22, amp: 9, sigma: 10 },
  // 缝山针：南部孤峰群
  { x: 10, z: -55, amp: 12, sigma: 15 },
  { x: 15, z: -60, amp: 8, sigma: 7 },
  { x: -6, z: -66, amp: 7, sigma: 9 },
  // 青天河沿岸：西南连绵峡谷
  { x: -40, z: -60, amp: 14, sigma: 20 },
  { x: -34, z: -68, amp: 9, sigma: 10 },
  { x: -52, z: -47, amp: 8, sigma: 11 },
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

/** 山脊噪声：用两个旋转方向的正弦叠加，打破高斯山的圆锥感 */
function ridgeNoise(x: number, z: number): number {
  const a = Math.sin(x * 0.09 + z * 0.05) * Math.sin(z * 0.07 - x * 0.03)
  const b = Math.sin(x * 0.17 - z * 0.11)
  return 0.6 * a + 0.28 * b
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

  let mountain = 0
  for (const hill of HILLS) mountain += gauss(x, z, hill)
  if (mountain > 0.4) h += mountain + mountain * ridgeNoise(x, z) * 0.22

  // 到场景中心距离：城市片区压平，外围保留地形起伏
  const d = Math.hypot(x, z)
  const flat = smoothstep(FLAT_RADIUS, BLEND_RADIUS, d)
  h *= flat

  // 限制最低高度，避免地表陷到路面以下
  return Math.max(-0.5, h)
}

/** 采样点局部最大坡度（米/米，中心差分步长 2m），用于抑制陡坡上的城市家具 */
export function slopeAt(x: number, z: number): number {
  return Math.max(
    Math.abs(heightAt(x + 1, z) - heightAt(x - 1, z)),
    Math.abs(heightAt(x, z + 1) - heightAt(x, z - 1)),
  ) / 2
}
