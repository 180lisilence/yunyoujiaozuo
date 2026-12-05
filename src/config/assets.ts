/**
 * 静态模型版本号。
 * 每次重新导出/替换 GLB 时改这里的值，URL 带上 ?v= 可绕过浏览器与代理缓存，
 * 避免"文件已更新但页面仍显示旧模型"的问题。
 */
export const ASSET_VERSION = 'r1-20261129e'

/** public 资源目录前缀（相对仓库根，避免在各调用处重复书写路径片段） */
export const ASSET_DIRS = {
  models: '/models',
  landmarkModels: '/models/landmarks',
  tiles: '/tiles',
  audio: '/audio',
  narration: '/audio/narration',
  spotImages: '/spot-images',
  landmarkImages: '/landmark-images',
} as const

/** 拼接带 base 前缀的 public 资源地址（兼容 GitHub Pages 子路径部署） */
export function assetUrl(path: string): string {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/$/, '')
  const p = path.replace(/^\//, '')
  return `${base}/${p}`
}

/** 拼接带版本号的模型地址 */
export function modelUrl(path: string): string {
  return `${assetUrl(path)}?v=${ASSET_VERSION}`
}
