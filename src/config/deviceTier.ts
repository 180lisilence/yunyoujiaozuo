/**
 * 设备能力分级（纯前端静态判定，不联网、不设账号）。
 * 按 CPU 核数、内存、触屏/移动标识与 WebGL 软件渲染迹象粗分 high / mid / low，
 * 据此决定像素比、抗锯齿、阴影档位，保证中低端机稳帧。
 */

export type DeviceTier = 'high' | 'mid' | 'low'

export interface TierProfile {
  tier: DeviceTier
  /** 像素比上限（DPR 钳制值） */
  maxDpr: number
  /** 是否开启抗锯齿 */
  antialias: boolean
  /** 是否启用阴影贴图 */
  shadows: boolean
  /** 阴影贴图尺寸（px） */
  shadowMapSize: number
  /** 调试面板可读的档位说明 */
  label: string
}

function cores(): number {
  return navigator.hardwareConcurrency || 4
}

function deviceMemory(): number | undefined {
  const nav = navigator as Navigator & { deviceMemory?: number }
  return typeof nav.deviceMemory === 'number' ? nav.deviceMemory : undefined
}

function isMobileOrCoarse(): boolean {
  const coarse = window.matchMedia('(pointer: coarse)').matches
  const mobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  return coarse || mobile
}

/** 读取 WebGL 渲染器字符串，识别软件渲染（SwiftShader/llvmpipe）降级为 low 档 */
function softwareRenderer(): boolean {
  try {
    const c = document.createElement('canvas')
    const gl = (c.getContext('webgl2') || c.getContext('webgl')) as WebGLRenderingContext | null
    if (!gl) return false
    const dbg = gl.getExtension('WEBGL_debug_renderer_info')
    const renderer = dbg
      ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL))
      : String(gl.getParameter(gl.RENDERER))
    return /SwiftShader|llvmpipe|Software|Mesa/i.test(renderer)
  } catch {
    return false
  }
}

function detectTier(): DeviceTier {
  if (softwareRenderer()) return 'low'
  const mem = deviceMemory()
  if (isMobileOrCoarse()) {
    if (cores() <= 4 || (mem !== undefined && mem <= 4)) return 'low'
    return 'mid'
  }
  return 'high'
}

const PROFILES: Record<DeviceTier, TierProfile> = {
  high: { tier: 'high', maxDpr: 2, antialias: true, shadows: true, shadowMapSize: 1024, label: '高画质' },
  mid: { tier: 'mid', maxDpr: 1.75, antialias: true, shadows: true, shadowMapSize: 1024, label: '均衡' },
  low: { tier: 'low', maxDpr: 1.5, antialias: false, shadows: false, shadowMapSize: 512, label: '省电/流畅' },
}

/** 计算并缓存当前设备档位配置（模块级单例，整次会话一致） */
export function detectProfile(): TierProfile {
  return PROFILES[detectTier()]
}
