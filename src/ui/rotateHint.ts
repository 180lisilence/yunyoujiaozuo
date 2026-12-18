/**
 * 竖屏横屏引导（从 main.ts 抽离）。
 *
 * 仅触屏竖屏时显示遮罩；以实时视口宽高比为事实基准，媒体查询仅作兜底。
 * 视口重排滞后时用防抖 + 多次延时刷新遮罩；需要同步重排画布时回调 onWorldResize。
 */

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

function detectTouchDevice(): boolean {
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    (navigator.maxTouchPoints > 0 && 'ontouchstart' in window)
  )
}

export function initRotateHint(onWorldResize?: () => void): void {
  const portraitMq = window.matchMedia('(orientation: portrait)')

  function isPortrait(): boolean {
    const w = window.innerWidth
    const h = window.innerHeight
    if (w > 0 && h > 0) return h > w
    return portraitMq.matches
  }

  function updateRotateHint() {
    const hint = $('rotate-hint')
    if (!hint) return
    hint.classList.toggle('show', detectTouchDevice() && isPortrait())
  }

  let orientTimer = 0
  function scheduleRotateUpdate() {
    updateRotateHint()
    window.clearTimeout(orientTimer)
    orientTimer = window.setTimeout(updateRotateHint, 120)
  }

  portraitMq.addEventListener('change', updateRotateHint)
  window.addEventListener('resize', scheduleRotateUpdate)
  window.addEventListener('orientationchange', () => {
    updateRotateHint()
    // 视口重排有延迟：100/300/600ms 三次刷新遮罩并重排渲染尺寸兜底
    ;[100, 300, 600].forEach((ms) =>
      window.setTimeout(() => {
        updateRotateHint()
        onWorldResize?.()
      }, ms),
    )
  })
  if (screen.orientation && typeof screen.orientation.addEventListener === 'function') {
    screen.orientation.addEventListener('change', scheduleRotateUpdate)
  }
  updateRotateHint()
}
