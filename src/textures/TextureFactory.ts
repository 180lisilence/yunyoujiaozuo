import * as THREE from 'three'

/** 可复现伪随机数 */
function mulberry32(seed: number) {
  return () => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function makeCanvas(size = 256): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext('2d')!
  return [canvas, ctx]
}

function toTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas)
  texture.wrapS = THREE.RepeatWrapping
  texture.wrapT = THREE.RepeatWrapping
  texture.repeat.set(repeatX, repeatY)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.anisotropy = 4
  return texture
}

/** 草地：深浅绿噪点与短草笔触 */
export function grassTexture(repeatX: number, repeatY: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256)
  const rand = mulberry32(101)
  ctx.fillStyle = '#35583a'
  ctx.fillRect(0, 0, 256, 256)

  for (let i = 0; i < 2600; i++) {
    const x = rand() * 256
    const y = rand() * 256
    const g = 70 + Math.floor(rand() * 60)
    ctx.fillStyle = `rgba(${g - 20}, ${g + 30}, ${g - 18}, ${0.25 + rand() * 0.35})`
    ctx.fillRect(x, y, 2, 3)
  }
  // 短草笔触
  for (let i = 0; i < 320; i++) {
    const x = rand() * 256
    const y = rand() * 256
    ctx.strokeStyle = `rgba(${60 + rand() * 40}, ${110 + rand() * 50}, ${60}, 0.5)`
    ctx.beginPath()
    ctx.moveTo(x, y)
    ctx.lineTo(x + (rand() - 0.5) * 3, y - 3 - rand() * 3)
    ctx.stroke()
  }
  return toTexture(canvas, repeatX, repeatY)
}

/** 沥青道路：颗粒噪点 + 两侧路缘线 */
export function roadTexture(repeatX: number, repeatY: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256)
  const rand = mulberry32(202)
  ctx.fillStyle = '#3c434f'
  ctx.fillRect(0, 0, 256, 256)

  for (let i = 0; i < 2200; i++) {
    const v = 50 + Math.floor(rand() * 40)
    ctx.fillStyle = `rgba(${v}, ${v + 4}, ${v + 10}, ${0.2 + rand() * 0.3})`
    ctx.fillRect(rand() * 256, rand() * 256, 2, 2)
  }
  // 路缘线（上下边缘浅色）
  ctx.fillStyle = 'rgba(210, 214, 220, 0.5)'
  ctx.fillRect(0, 6, 256, 3)
  ctx.fillRect(0, 247, 256, 3)
  return toTexture(canvas, repeatX, repeatY)
}

/** 建筑墙面：底色 + 错缝窗户网格 */
export function wallTexture(
  base: string,
  repeatX: number,
  repeatY: number,
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256)
  const rand = mulberry32(303)
  ctx.fillStyle = base
  ctx.fillRect(0, 0, 256, 256)

  // 墙面明暗噪点
  for (let i = 0; i < 900; i++) {
    ctx.fillStyle = `rgba(255,255,255,${rand() * 0.06})`
    ctx.fillRect(rand() * 256, rand() * 256, 3, 3)
  }

  // 窗户阵列
  const cols = 5
  const rows = 6
  const cw = 256 / cols
  const ch = 256 / rows
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const wx = c * cw + cw * 0.22
      const wy = r * ch + ch * 0.25
      ctx.fillStyle = 'rgba(30, 42, 58, 0.85)'
      ctx.fillRect(wx, wy, cw * 0.56, ch * 0.5)
      ctx.fillStyle = 'rgba(180, 210, 235, 0.25)'
      ctx.fillRect(wx + 2, wy + 2, cw * 0.56 - 4, ch * 0.2)
    }
  }
  return toTexture(canvas, repeatX, repeatY)
}

/** 水面：蓝绿底色 + 波纹高光 */
export function waterTexture(repeatX: number, repeatY: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256)
  const rand = mulberry32(404)
  const grad = ctx.createLinearGradient(0, 0, 0, 256)
  grad.addColorStop(0, '#2f7d96')
  grad.addColorStop(1, '#25637a')
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, 256, 256)

  // 波纹高光条
  for (let i = 0; i < 40; i++) {
    const y = rand() * 256
    ctx.strokeStyle = `rgba(200, 235, 245, ${0.12 + rand() * 0.2})`
    ctx.lineWidth = 1 + rand() * 1.5
    ctx.beginPath()
    ctx.moveTo(rand() * 60, y)
    ctx.lineTo(180 + rand() * 76, y + (rand() - 0.5) * 6)
    ctx.stroke()
  }
  return toTexture(canvas, repeatX, repeatY)
}
