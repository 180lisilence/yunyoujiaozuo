import { describe, it, expect } from 'vitest'
import {
  spotProgress,
  landmarkProgress,
  rankTitle,
  isAnswerCorrect,
  dedupeTrail,
  computeAchievements,
  type CheckableSpot,
} from '../progress'

const SPOTS: CheckableSpot[] = [
  { id: 'a', checkable: true },
  { id: 'b', checkable: true },
  { id: 'c', checkable: false },
]

const LANDMARKS = [{ id: 'l1' }, { id: 'l2' }, { id: 'l3' }]

describe('进度统计', () => {
  it('景点打卡进度：可打卡集合统计，不可打卡不计入总数', () => {
    const p = spotProgress(SPOTS, new Set(['a']))
    expect(p).toEqual({ done: 1, total: 2, pct: 50 })
  })

  it('景点全打卡与空集边界', () => {
    expect(spotProgress(SPOTS, new Set(['a', 'b']))).toEqual({ done: 2, total: 2, pct: 100 })
    expect(spotProgress(SPOTS, new Set())).toEqual({ done: 0, total: 2, pct: 0 })
  })

  it('地标浏览进度', () => {
    expect(landmarkProgress(LANDMARKS, new Set(['l1', 'l2']))).toEqual({ done: 2, total: 3, pct: 67 })
  })

  it('空全集：pct 为 0 且不除零', () => {
    expect(spotProgress([], new Set())).toEqual({ done: 0, total: 0, pct: 0 })
    expect(landmarkProgress([], new Set())).toEqual({ done: 0, total: 0, pct: 0 })
  })
})

describe('称号分档', () => {
  it('按综合百分比分档：0% 启程旅人，15% 初来乍到，40% 城市探索家，70% 深度漫游者，100% 走遍全域', () => {
    const sp = { done: 0, total: 2, pct: 0 }
    const lp = { done: 0, total: 3, pct: 0 }
    expect(rankTitle(sp, lp).title).toBe('启程旅人')
    // 1/5 = 20%，落初来乍到
    expect(rankTitle({ done: 1, total: 2, pct: 50 }, lp).title).toBe('初来乍到')
    // 4/5 = 80%，落深度漫游者
    expect(rankTitle({ done: 2, total: 2, pct: 100 }, { done: 2, total: 3, pct: 67 }).title).toBe('深度漫游者')
    expect(rankTitle({ done: 2, total: 2, pct: 100 }, { done: 3, total: 3, pct: 100 }).title).toBe('走遍全域')
  })
})

describe('答题判分', () => {
  it('正确选择返回 true，错误返回 false', () => {
    expect(isAnswerCorrect(0, 0, 4)).toBe(true)
    expect(isAnswerCorrect(1, 0, 4)).toBe(false)
  })

  it('边界与异常输入：越界、非整数、选项数为 0 均判 false', () => {
    expect(isAnswerCorrect(-1, 0, 4)).toBe(false)
    expect(isAnswerCorrect(4, 0, 4)).toBe(false)
    expect(isAnswerCorrect(0, 4, 4)).toBe(false)
    expect(isAnswerCorrect(1.5, 1, 4)).toBe(false)
    expect(isAnswerCorrect(0, 0, 0)).toBe(false)
  })
})

describe('足迹去重统计', () => {
  it('重复 id 只保留首次时间，按时间升序', () => {
    const r = dedupeTrail([
      { id: 'a', name: 'A', at: 30 },
      { id: 'b', name: 'B', at: 10 },
      { id: 'a', name: 'A-重复', at: 5 },
    ])
    expect(r.count).toBe(2)
    expect(r.unique.sort()).toEqual(['a', 'b'])
    expect(r.sorted.map((x) => x.id)).toEqual(['b', 'a'])
    // 重复条目不覆盖首次时间
    expect(r.sorted.find((x) => x.id === 'a')!.at).toBe(30)
  })

  it('空数组与缺字段条目被过滤', () => {
    expect(dedupeTrail([]).count).toBe(0)
    const r = dedupeTrail([{ id: '', name: '空', at: 1 }, { id: 'x', name: 'X', at: NaN }])
    expect(r.count).toBe(0)
  })
})

describe('成就判定', () => {
  const base = {
    checked: new Set<string>(),
    visited: new Set<string>(),
    quizCorrect: new Set<string>(),
    spots: SPOTS,
    landmarks: LANDMARKS,
    quizTotal: 2,
  }

  it('初始全未解锁', () => {
    const r = computeAchievements(base)
    expect(r.every((a) => !a.unlocked)).toBe(true)
  })

  it('打卡首个景点解锁 first-spot；全景点解锁 spot-collector', () => {
    const r = computeAchievements({ ...base, checked: new Set(['a']) })
    const map = Object.fromEntries(r.map((a) => [a.id, a.unlocked]))
    expect(map['first-spot']).toBe(true)
    expect(map['spot-collector']).toBe(false)
    const r2 = computeAchievements({ ...base, checked: new Set(['a', 'b']) })
    expect(Object.fromEntries(r2.map((a) => [a.id, a.unlocked]))['spot-collector']).toBe(true)
  })

  it('答题全对解锁 quiz-master', () => {
    const r = computeAchievements({ ...base, quizCorrect: new Set(['q1', 'q2']) })
    const map = Object.fromEntries(r.map((a) => [a.id, a.unlocked]))
    expect(map['quiz-rookie']).toBe(true)
    expect(map['quiz-master']).toBe(true)
  })

  it('全走遍解锁 full-explorer', () => {
    const r = computeAchievements({
      ...base,
      checked: new Set(['a', 'b']),
      visited: new Set(['l1', 'l2', 'l3']),
    })
    const map = Object.fromEntries(r.map((a) => [a.id, a.unlocked]))
    expect(map['full-explorer']).toBe(true)
  })
})
