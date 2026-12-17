/**
 * 从 src/data 静态内置数据生成 public/data/*.json（方向五）。
 * 静态数据里图片/音频已是 assetUrl 拼好的完整路径；这里按资源目录还原为 public 相对路径，
 * JSON 内不带站点前缀，加载时由 loader 统一补前缀。
 * 运行：node --import tsx tools/export-data-json.ts
 */
import { writeFileSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { SPOTS } from '../src/data/spots.ts'
import { LANDMARKS } from '../src/data/landmarks.ts'
import { QUIZ } from '../src/data/quiz.ts'

// 脚本在工程根目录下运行（node --import tsx tools/export-data-json.ts），根取 cwd
const root = process.cwd()
const outDir = join(root, 'public', 'data')
mkdirSync(outDir, { recursive: true })

// 从完整路径（/yunyoujiaozuo/spot-images/xx.jpg 或 /spot-images/xx.jpg）还原 public 相对路径
function rel(url) {
  if (!url) return undefined
  const m = url.match(/(spot-images|landmark-images|audio\/narration)\/[^/]+$/)
  return m ? m[0] : url
}

const spotsOut = SPOTS.map((s) => ({
  id: s.id,
  name: s.name,
  category: s.category,
  type: s.type,
  desc: s.desc,
  position: s.position,
  checkable: s.checkable,
  image: rel(s.image),
  view: s.view,
}))

const landmarksOut = LANDMARKS.map((l) => ({
  id: l.id,
  name: l.name,
  category: l.category,
  position: l.position,
  desc: l.desc,
  badge: l.badge,
  image: rel(l.image),
  spotId: l.spotId,
  submap: l.submap,
  audio: rel(l.audio),
}))

const quizOut = QUIZ.map((q) => ({
  id: q.id,
  q: q.q,
  options: q.options,
  answer: q.answer,
  note: q.note,
}))

writeFileSync(join(outDir, 'spots.json'), JSON.stringify(spotsOut, null, 2))
writeFileSync(join(outDir, 'landmarks.json'), JSON.stringify(landmarksOut, null, 2))
writeFileSync(join(outDir, 'quiz.json'), JSON.stringify(quizOut, null, 2))
console.log('DIR', outDir, existsSync(join(outDir, 'spots.json')))
console.log(`EXPORT spots=${spotsOut.length} landmarks=${landmarksOut.length} quiz=${quizOut.length} -> public/data/`)
