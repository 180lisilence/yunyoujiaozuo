/**
 * 静态模型版本号。
 * 每次重新导出/替换 GLB 时改这里的值，URL 带上 ?v= 可绕过浏览器与代理缓存，
 * 避免"文件已更新但页面仍显示旧模型"的问题。
 */
export const ASSET_VERSION = 'r1-20261129d'

/** 拼接带版本号的模型地址 */
export function modelUrl(path: string): string {
  return `${path}?v=${ASSET_VERSION}`
}
