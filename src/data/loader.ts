/**
 * 数据资产层（方向五）：
 * - 优先从 public/data/*.json 异步加载点位 / 地标 / 题库，换城市或改内容只需改 JSON，无需重新构建。
 * - JSON 加载失败时回退到 src/data 下的静态内置数据，保证离线与异常情况下可用。
 *
 * JSON 内 image / audio 字段存放 public 下的完整资源相对路径（如 spot-images/xxx.jpg），
 * 由本文件统一通过 assetUrl 补站点前缀，与静态导入口径一致。
 */
import { assetUrl, ASSET_DIRS } from '../config/assets'
import { SPOTS, type SpotConfig } from './spots'
import { LANDMARKS, type LandmarkConfig } from './landmarks'
import { QUIZ, type QuizQuestion } from './quiz'

async function fetchJson<T>(file: string): Promise<T | null> {
  try {
    const res = await fetch(assetUrl(`data/${file}`))
    if (!res.ok) return null
    return (await res.json()) as T
  } catch {
    return null
  }
}

/** 规范化点位数据：补齐默认值、补资源前缀 */
function normalizeSpot(raw: Record<string, unknown>): SpotConfig {
  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? ''),
    category: String(raw.category ?? ''),
    type: (raw.type === 'sandtable' ? 'sandtable' : 'spot') as SpotConfig['type'],
    desc: String(raw.desc ?? ''),
    position: (raw.position as [number, number]) ?? [0, 0],
    checkable: Boolean(raw.checkable),
    image: raw.image ? assetUrl(String(raw.image)) : undefined,
    audio: raw.audio ? assetUrl(String(raw.audio)) : undefined,
    view: raw.view as SpotConfig['view'],
  }
}

function normalizeLandmark(raw: Record<string, unknown>): LandmarkConfig {
  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? ''),
    category: String(raw.category ?? '') as LandmarkConfig['category'],
    position: (raw.position as [number, number]) ?? [0, 0],
    desc: String(raw.desc ?? ''),
    badge: raw.badge ? String(raw.badge) : undefined,
    image: raw.image ? assetUrl(String(raw.image)) : undefined,
    spotId: raw.spotId ? String(raw.spotId) : undefined,
    submap: raw.submap as LandmarkConfig['submap'],
    audio: raw.audio ? assetUrl(String(raw.audio)) : undefined,
  }
}

function normalizeQuiz(raw: Record<string, unknown>): QuizQuestion {
  return {
    id: String(raw.id ?? ''),
    q: String(raw.q ?? ''),
    options: Array.isArray(raw.options) ? raw.options.map(String) : [],
    answer: Number(raw.answer ?? 0),
    note: String(raw.note ?? ''),
  }
}

export interface DataBundle {
  spots: SpotConfig[]
  landmarks: LandmarkConfig[]
  quiz: QuizQuestion[]
  /** 本次是否来自 JSON；false 表示走静态内置兜底 */
  fromJson: boolean
}

/**
 * 加载全部业务数据。先尝试 JSON，任一缺失/失败则整体回退静态内置数据，
 * 避免半 JSON 半硬编码造成字段不一致。
 */
export async function loadData(): Promise<DataBundle> {
  const [spotsJson, landmarksJson, quizJson] = await Promise.all([
    fetchJson<Record<string, unknown>[]>('spots.json'),
    fetchJson<Record<string, unknown>[]>('landmarks.json'),
    fetchJson<Record<string, unknown>[]>('quiz.json'),
  ])

  if (spotsJson && landmarksJson && quizJson) {
    return {
      spots: spotsJson.map(normalizeSpot),
      landmarks: landmarksJson.map(normalizeLandmark),
      quiz: quizJson.map(normalizeQuiz),
      fromJson: true,
    }
  }

  return { spots: SPOTS, landmarks: LANDMARKS, quiz: QUIZ, fromJson: false }
}

// 复用现有资源目录常量，避免外部重复拼路径
export { ASSET_DIRS }
