/**
 * 图片加载兜底：依次尝试候选地址，全部失败则隐藏图片，避免裂图占位。
 * 纯前端运行时不做格式转码；WebP/AVIF 候选由 assets.imageUrlCandidates 生成。
 */

/** 候选地址依次加载；任一成功即停止，全失败隐藏 */
export function bindImageWithFallback(img: HTMLImageElement, candidates: string[]): void {
  let idx = 0
  const next = () => {
    if (idx >= candidates.length) {
      img.style.display = 'none'
      return
    }
    img.src = candidates[idx++]
  }
  img.addEventListener('error', next)
  next()
}
