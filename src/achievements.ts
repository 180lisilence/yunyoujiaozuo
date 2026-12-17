/**
 * 成就墙独立页面（方向七）。
 * 从 localStorage 读取打卡 / 浏览 / 答题记录，复用纯逻辑层 computeAchievements 计算解锁态，
 * 卡片网格展示：已解锁亮色、未解锁灰色；已解锁卡片可点击跳回主场景对应点位。
 * 独立页面，不侵入主流程；删除入口与本文件即可回退。
 */
import { STORAGE_KEYS } from './config/app'
import { loadData } from './data/loader'
import { computeAchievements } from './logic/progress'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

function readSet(key: string): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(key) || '[]'))
  } catch {
    return new Set()
  }
}

/** 成就 id -> 展示徽章 / 标题（与纯逻辑层判定一一对应） */
const ACHIEVEMENT_META: Record<string, { badge: string; title: string; target?: string }> = {
  'first-spot': { badge: '🌱', title: '初入景点', target: 'spot' },
  'spot-collector': { badge: '📌', title: '景点打卡达人', target: 'spot' },
  'first-landmark': { badge: '📍', title: '初识地标', target: 'landmark' },
  'landmark-collector': { badge: '🗺', title: '地标博览家', target: 'landmark' },
  'quiz-rookie': { badge: '💡', title: '答题新手' },
  'quiz-master': { badge: '🎓', title: '知识问答通关' },
  'full-explorer': { badge: '🏆', title: '走遍全域' },
}

async function main() {
  const data = await loadData()
  const checked = readSet(STORAGE_KEYS.checkedSpots)
  const visited = readSet(STORAGE_KEYS.visitedLandmarks)
  const quizCorrect = readSet(STORAGE_KEYS.quizCorrect)

  const achievements = computeAchievements({
    checked,
    visited,
    quizCorrect,
    spots: data.spots,
    landmarks: data.landmarks,
    quizTotal: data.quiz.length,
  })

  const unlocked = achievements.filter((a) => a.unlocked).length
  const summary = $('summary')
  summary.innerHTML = `已解锁 <b>${unlocked}</b> / ${achievements.length} 项成就 · 打卡 ${checked.size} 个景点 · 浏览 ${visited.size} 个地标 · 答对 ${quizCorrect.size} 道问答`

  const grid = $('grid')
  grid.innerHTML = ''

  // 已解锁卡片可跳转的目标点位 id（取第一个已打卡景点 / 已浏览地标）
  const firstSpot = data.spots.find((s) => checked.has(s.id))
  const firstLandmark = data.landmarks.find((l) => visited.has(l.id))

  for (const a of achievements) {
    const meta = ACHIEVEMENT_META[a.id] ?? { badge: '🎖', title: a.id }
    const card = document.createElement('div')
    card.className = `card${a.unlocked ? '' : ' locked'}`

    let targetId: string | undefined
    if (a.unlocked && meta.target === 'spot') targetId = firstSpot?.id
    if (a.unlocked && meta.target === 'landmark') targetId = firstLandmark?.id
    if (targetId) card.classList.add('jump')

    card.innerHTML = `
      <div class="badge">${meta.badge}</div>
      <h3>${meta.title}</h3>
      <p>${a.detail}</p>
      <div class="state">${a.unlocked ? '已解锁' : '未解锁'}</div>`

    if (targetId) {
      card.addEventListener('click', () => {
        // 带回主场景并定位到对应点位；主场景读取 hash 自动聚焦
        location.href = `./index.html#focus=${targetId}`
      })
    }
    grid.appendChild(card)
  }
}

main().catch(() => {
  $('summary').textContent = '本地数据读取失败，无法生成成就墙。'
})
