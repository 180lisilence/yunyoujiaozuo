/**
 * 纯逻辑层：成就/进度/答题/足迹统计的无副作用函数。
 * 不依赖 Three.js、DOM、localStorage，可直接被单测与页面复用。
 */

/** 可打卡景点全集（完成度统计口径） */
export interface CheckableSpot {
  id: string
  checkable: boolean
}

/** 地标全集（浏览完成度统计口径） */
export interface LandmarkLike {
  id: string
}

/** 进度结果 */
export interface ProgressResult {
  done: number
  total: number
  pct: number
}

/** 景点打卡进度：total 为可打卡景点数，done 为已打卡数 */
export function spotProgress(
  spots: CheckableSpot[],
  checked: ReadonlySet<string>,
): ProgressResult {
  const checkable = spots.filter((s) => s.checkable)
  const total = checkable.length
  const done = checkable.filter((s) => checked.has(s.id)).length
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0 }
}

/** 地标浏览进度：total 为地标总数，done 为已浏览数 */
export function landmarkProgress(
  landmarks: LandmarkLike[],
  visited: ReadonlySet<string>,
): ProgressResult {
  const total = landmarks.length
  const done = landmarks.filter((l) => visited.has(l.id)).length
  return { done, total, pct: total ? Math.round((done / total) * 100) : 0 }
}

/**
 * 综合完成度分档称号。
 * 按景点 + 地标合并的完成百分比分四档，pct 为 0–100 整数。
 */
export function rankTitle(
  spot: ProgressResult,
  landmark: ProgressResult,
): { title: string; badge: string; pct: number } {
  const total = spot.total + landmark.total
  const done = spot.done + landmark.done
  const pct = total ? Math.round((done / total) * 100) : 0
  if (pct >= 100) return { title: '走遍全域', badge: '🏆', pct }
  if (pct >= 70) return { title: '深度漫游者', badge: '🥇', pct }
  if (pct >= 40) return { title: '城市探索家', badge: '🥈', pct }
  if (pct >= 15) return { title: '初来乍到', badge: '🥉', pct }
  return { title: '启程旅人', badge: '🌱', pct }
}

/**
 * 答题判分：选择下标是否正确。
 * 非法输入（选项非整数、越界、缺正确下标）返回 false，不抛异常。
 */
export function isAnswerCorrect(
  choice: number,
  answer: number,
  optionCount: number,
): boolean {
  if (!Number.isInteger(choice) || !Number.isInteger(answer)) return false
  if (optionCount <= 0) return false
  if (answer < 0 || answer >= optionCount) return false
  if (choice < 0 || choice >= optionCount) return false
  return choice === answer
}

/**
 * 足迹去重统计：返回去重后的 id 集合数量与有序条目。
 * 输入条目可为空、重复；缺字段的条目被过滤。
 */
export interface TrailEntry {
  id: string
  name: string
  at: number
}

export function dedupeTrail(entries: TrailEntry[]): {
  unique: string[]
  count: number
  sorted: TrailEntry[]
} {
  const seen = new Set<string>()
  const valid: TrailEntry[] = []
  for (const e of entries ?? []) {
    if (!e || typeof e.id !== 'string' || !e.id) continue
    if (typeof e.at !== 'number' || !Number.isFinite(e.at)) continue
    if (seen.has(e.id)) continue
    seen.add(e.id)
    valid.push({ id: e.id, name: e.name ?? '', at: e.at })
  }
  const sorted = [...valid].sort((a, b) => a.at - b.at)
  return { unique: [...seen], count: seen.size, sorted }
}

/**
 * 成就判定：按三集合完成度计算每个成就是否解锁。
 * 返回固定结构，便于成就墙卡片渲染与单测断言。
 */
export interface AchievementInput {
  checked: ReadonlySet<string>
  visited: ReadonlySet<string>
  quizCorrect: ReadonlySet<string>
  spots: CheckableSpot[]
  landmarks: LandmarkLike[]
  quizTotal: number
}

export interface AchievementResult {
  id: string
  unlocked: boolean
  detail: string
}

export function computeAchievements(input: AchievementInput): AchievementResult[] {
  const sp = spotProgress(input.spots, input.checked)
  const lp = landmarkProgress(input.landmarks, input.visited)
  const quizDone = input.quizCorrect.size
  const quizTotal = input.quizTotal

  return [
    {
      id: 'first-spot',
      unlocked: sp.done >= 1,
      detail: `打卡 1 个景点（${sp.done}/${sp.total}）`,
    },
    {
      id: 'spot-collector',
      unlocked: sp.total > 0 && sp.done >= sp.total,
      detail: `打卡全部景点（${sp.done}/${sp.total}）`,
    },
    {
      id: 'first-landmark',
      unlocked: lp.done >= 1,
      detail: `浏览 1 个地标（${lp.done}/${lp.total}）`,
    },
    {
      id: 'landmark-collector',
      unlocked: lp.total > 0 && lp.done >= lp.total,
      detail: `浏览全部地标（${lp.done}/${lp.total}）`,
    },
    {
      id: 'quiz-rookie',
      unlocked: quizDone >= 1,
      detail: `答对 1 道知识问答（${quizDone}/${quizTotal}）`,
    },
    {
      id: 'quiz-master',
      unlocked: quizTotal > 0 && quizDone >= quizTotal,
      detail: `答对全部知识问答（${quizDone}/${quizTotal}）`,
    },
    {
      id: 'full-explorer',
      unlocked:
        sp.total > 0 && sp.done >= sp.total && lp.total > 0 && lp.done >= lp.total,
      detail: '景点与地标全部走遍',
    },
  ]
}
