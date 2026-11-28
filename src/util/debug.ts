/** 全局调试开关：URL 带 ?debug=1 时打开；默认关闭，不向生产控制台输出调试信息。 */
export const DEBUG =
  typeof location !== 'undefined' &&
  new URLSearchParams(location.search).has('debug')

/** 仅在调试开关打开时输出 console.log */
export function debugLog(...args: unknown[]): void {
  if (DEBUG) console.log(...args)
}
