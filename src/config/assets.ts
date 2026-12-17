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
  const base = (import.meta.env?.BASE_URL || '/').replace(/\/$/, '')
  const p = path.replace(/^\//, '')
  return `${base}/${p}`
}

/** 拼接带版本号的模型地址 */
export function modelUrl(path: string): string {
  return `${assetUrl(path)}?v=${ASSET_VERSION}`
}

/**
 * 资产压缩开关（方向二）。
 * true：优先使用 public/compressed 下的 Draco 压缩产物；产物缺失时自动回退原件。
 * false：一律使用原始 GLB（压缩管线出问题时一键切回）。
 */
export const COMPRESS_ASSETS = true

/** 模型地址：按开关映射到压缩产物目录，加载失败由调用方回退原地址 */
export function compressedModelUrl(path: string): string {
  const p = path.replace(/^\//, '')
  // 仅对 public/models 下的模型做目录映射；其余路径原样返回
  if (COMPRESS_ASSETS && p.startsWith('models/')) {
    const compressed = `compressed/${p}`
    return `${assetUrl(compressed)}?v=${ASSET_VERSION}`
  }
  return modelUrl(path)
}
