/**
 * 知识问答控制器（从 main.ts 抽离）。
 *
 * 自包含答题状态机：题号 / 是否已作答在内部维护；
 * 题库与已答对集合由 main 注入，答对后通过 onCorrect 回调持久化。
 * 纯前端、不联网；DOM 元素 id 与主场景一致。
 */
import type { QuizQuestion } from '../data/quiz'

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T

export interface QuizDeps {
  /** 题库 getter：数据由启动流程异步填充，取用时读最新数组 */
  quiz: () => QuizQuestion[]
  quizCorrect: Set<string>
  onCorrect: (id: string) => void
}

export interface QuizController {
  openQuiz: () => void
  closeQuiz: () => void
}

export function createQuizController(deps: QuizDeps): QuizController {
  const { quizCorrect, onCorrect } = deps
  let quizIdx = 0
  let quizAnswered = false

  function currentQuiz(): QuizQuestion[] {
    return deps.quiz()
  }

  function renderQuiz() {
    const body = $('quiz-body')
    const prog = $('quiz-progress')
    if (!body || !prog) return
    const list = currentQuiz()
    prog.textContent = `第 ${Math.min(quizIdx + 1, list.length)} / ${list.length} 题 · 已答对 ${quizCorrect.size}`
    const q = list[quizIdx]
    quizAnswered = false
    body.innerHTML = ''
    const qEl = document.createElement('div')
    qEl.className = 'quiz-q'
    qEl.textContent = q.q
    body.appendChild(qEl)
    const opts = document.createElement('div')
    opts.className = 'quiz-opts'
    q.options.forEach((text, i) => {
      const btn = document.createElement('button')
      btn.textContent = text
      btn.addEventListener('click', () => answerQuiz(i, opts))
      opts.appendChild(btn)
    })
    body.appendChild(opts)
  }

  function answerQuiz(choice: number, opts: HTMLElement) {
    if (quizAnswered) return
    quizAnswered = true
    const q = currentQuiz()[quizIdx]
    const buttons = Array.from(opts.querySelectorAll('button'))
    buttons.forEach((b, i) => {
      b.disabled = true
      if (i === q.answer) b.classList.add('correct')
      else if (i === choice) b.classList.add('wrong')
    })
    if (choice === q.answer) {
      if (!quizCorrect.has(q.id)) {
        quizCorrect.add(q.id)
        onCorrect(q.id)
      }
    }
    const note = document.createElement('div')
    note.className = 'quiz-note'
    note.textContent = (choice === q.answer ? '✅ 答对了。' : '💡 ') + q.note
    $('quiz-body')?.appendChild(note)
    const next = document.createElement('button')
    next.style.cssText = 'margin-top:12px;width:100%;background:#2b4a70;color:#e8eef7;border:none;border-radius:10px;padding:10px;cursor:pointer;'
    next.textContent = quizIdx + 1 < currentQuiz().length ? '下一题' : '查看结果'
    next.addEventListener('click', () => {
      if (quizIdx + 1 < currentQuiz().length) {
        quizIdx += 1
        renderQuiz()
      } else {
        renderQuizResult()
      }
    })
    $('quiz-body')?.appendChild(next)
  }

  function renderQuizResult() {
    const body = $('quiz-body')
    const prog = $('quiz-progress')
    if (!body || !prog) return
    const list = currentQuiz()
    prog.textContent = `共 ${list.length} 题 · 答对 ${quizCorrect.size}`
    body.innerHTML = ''
    const box = document.createElement('div')
    box.className = 'quiz-result'
    const big = document.createElement('div')
    big.className = 'big'
    big.textContent = quizCorrect.size === list.length ? '🏆 全部答对，走遍全域！' : `答对 ${quizCorrect.size} / ${list.length}`
    const tip = document.createElement('p')
    tip.style.cssText = 'opacity:.75;font-size:13px;'
    tip.textContent = quizCorrect.size === currentQuiz().length ? '知识问答已通关。' : '答错的题目可重新挑战，解析已附在题后。'
    const again = document.createElement('button')
    again.style.cssText = 'margin-top:12px;background:#2b4a70;color:#e8eef7;border:none;border-radius:10px;padding:10px 18px;cursor:pointer;'
    again.textContent = '再答一轮'
    again.addEventListener('click', () => {
      quizIdx = 0
      renderQuiz()
    })
    box.appendChild(big)
    box.appendChild(tip)
    box.appendChild(again)
    body.appendChild(box)
  }

  function openQuiz() {
    quizIdx = 0
    renderQuiz()
    $('quiz-panel')?.classList.remove('hidden')
  }

  function closeQuiz() {
    $('quiz-panel')?.classList.add('hidden')
  }

  return { openQuiz, closeQuiz }
}
