/**
 * 音频闭环：
 * - BGM：优先播放授权真人音频（setBgmTrack 挂载 URL，循环）；未挂载时回退
 *   WebAudio 程序化持续氛围双音。
 * - 点位讲解：优先真人讲解音频；素材缺失 / 加载失败时，用浏览器自带语音合成
 *   朗读介绍文字（TTS 兜底）；浏览器无语音合成时按字数估算时长，仅保留字幕继续。
 * - 讲解防串段：代际编号 + 朗读对象集合，切换点位 / 退出时旧朗读自动失效，
 *   避免两段声音叠在一起。
 * - 静音开关；子地图进出暂停 / 恢复 BGM。
 *
 * 授权素材约定（目录前缀见 config/assets.ts 的 ASSET_DIRS）：
 *   BGM       -> audio/bgm.wav（setBgmTrack 传入 assetUrl(ASSET_DIRS.audio + '/bgm.wav')）
 *   点位讲解  -> audio/narration/{spotId}.wav
 * 素材就位前无需改动主流程，全部走程序化占位 / TTS 兜底。
 */

import { assetUrl, ASSET_DIRS } from '../config/assets'
import { SCENE_SETTINGS } from '../config/sceneSettings'

/** 按句拆分：Chrome 单句超约 15 秒会自行中断，按句朗读便于兜底续播 */
function splitSentences(text: string): string[] {
  return (text.match(/[^.!?;。！？;：]+[.!?;。！？;：」"]*\s*/g) ?? [text])
    .map((s) => s.trim())
    .filter(Boolean)
}

/** 无语音合成时的估算朗读时长（毫秒）：每字符毫秒数，封顶最短时长 */
function estimateDurationMs(text: string, rate: number): number {
  const perChar = SCENE_SETTINGS.narration.msPerChar
  const min = SCENE_SETTINGS.narration.minDurationMs
  return Math.max(min, (text.length * perChar) / Math.max(rate, 0.1))
}

class AudioManager {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private bgmGain: GainNode | null = null
  private bgmNodes: OscillatorNode[] = []
  private started = false
  private muted = false

  /** 授权真人 BGM 轨道；为空时使用程序化氛围音 */
  private bgmAudio: HTMLAudioElement | null = null
  /** 当前点位讲解音频；切换点位时停止上一段 */
  private narrationAudio: HTMLAudioElement | null = null
  /** 讲解结束（自然播完 / 停止 / 失败 / TTS 结束）回调，供字幕条隐藏 */
  private narrationEndHandlers: (() => void)[] = []

  // ---- TTS 兜底状态 ----
  private synth: SpeechSynthesis | null =
    typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null
  private voice: SpeechSynthesisVoice | null = null
  /** 代际编号：每次切步 / 暂停 / 退出自增，旧朗读凭编号判断自己已过时 */
  private narrationGeneration = 0
  /** 在途朗读对象：Chrome 下无引用可能丢失 onend 事件，挂在集合里兜底 */
  private pendingUtterances = new Set<SpeechSynthesisUtterance>()
  /** 纯兜底（无 TTS）时的估算定时器句柄 */
  private fallbackTimer: ReturnType<typeof setTimeout> | null = null

  constructor() {
    // voices 首次常异步到达；到达后刷新选声，避免第一句用不上中文语音
    if (this.synth) {
      this.synth.addEventListener('voiceschanged', () => this.pickVoice())
      this.pickVoice()
    }
  }

  private ensure(): AudioContext | null {
    if (typeof window === 'undefined') return null
    if (!this.ctx) {
      const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
      if (!Ctor) return null
      this.ctx = new Ctor()
      this.master = this.ctx.createGain()
      this.master.gain.value = this.muted ? 0 : 1
      this.master.connect(this.ctx.destination)
      this.bgmGain = this.ctx.createGain()
      this.bgmGain.gain.value = 0.12
      this.bgmGain.connect(this.master)
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume()
    return this.ctx
  }

  /** 首次用户交互（点击 / 按键）时调用，解锁 AudioContext 并启动 BGM */
  unlock() {
    if (this.ensure()) this.startBgm()
  }

  private startBgm() {
    if (this.started) return
    this.started = true
    // 已挂载授权 BGM 音频：交给 <audio> 循环播放；失败则回退程序化氛围垫底
    if (this.bgmAudio) {
      this.bgmAudio.play().catch(() => this.startAmbient())
      return
    }
    this.startAmbient()
  }

  /** 无授权素材：柔和持续双音氛围垫底（占位 BGM） */
  private startAmbient() {
    if (!this.ctx) return
    ;[220, 330].forEach((freq) => {
      const osc = this.ctx!.createOscillator()
      osc.type = 'sine'
      osc.frequency.value = freq
      const g = this.ctx!.createGain()
      g.gain.value = 0.15
      osc.connect(g)
      g.connect(this.bgmGain!)
      osc.start()
      this.bgmNodes.push(osc)
    })
  }

  /**
   * 挂载授权真人 BGM 轨道；传 null 或不传则回退程序化氛围音。
   * 素材就位后在启动处调用：audio.setBgmTrack(assetUrl(`${ASSET_DIRS.audio}/bgm.wav`))
   */
  setBgmTrack(url: string | null = null) {
    if (this.bgmAudio) {
      this.bgmAudio.pause()
      this.bgmAudio = null
    }
    if (!url) return
    const a = new Audio()
    a.src = url
    a.loop = true
    a.volume = 0.5
    this.bgmAudio = a
    if (this.started) a.play().catch(() => this.startAmbient())
  }

  /** 注册讲解结束回调（自然播完 / 停止 / 失败 / TTS 结束均触发一次） */
  onNarrationEnd(handler: () => void) {
    this.narrationEndHandlers.push(handler)
  }

  private fireNarrationEnd() {
    const handlers = this.narrationEndHandlers
    this.narrationEndHandlers = []
    handlers.forEach((h) => h())
  }

  /** 停止并释放当前点位讲解音频与 TTS（退出子地图 / 返回选角 / 切换点位时调用） */
  stopNarration() {
    this.narrationGeneration++
    if (this.fallbackTimer) {
      clearTimeout(this.fallbackTimer)
      this.fallbackTimer = null
    }
    this.pendingUtterances.clear()
    if (this.synth) this.synth.cancel()
    if (this.narrationAudio) {
      this.narrationAudio.pause()
      this.narrationAudio.removeAttribute('src')
      this.narrationAudio.load()
      this.narrationAudio = null
    }
    this.fireNarrationEnd()
  }

  /**
   * 点位讲解：优先真人音频；缺失 / 失败回退 TTS 朗读介绍文字；
   * 浏览器无语音合成时按估算时长走字幕兜底。
   * @param spotId 点位 id（默认音频路径按此拼接）
   * @param audioUrl 讲解音频地址（缺省按 narration/{spotId}.wav 拼接）
   * @param text 介绍文字，用于 TTS 兜底与字幕
   */
  playNarration(spotId: string, audioUrl?: string, text?: string) {
    this.stopNarration()
    const url = audioUrl || assetUrl(`${ASSET_DIRS.narration}/${spotId}.wav`)

    // 有真人音频：尝试播放；任何失败都回退 TTS / 字幕兜底
    const a = new Audio()
    a.src = url
    a.volume = 1
    const onFail = () => {
      if (this.narrationAudio === a) this.narrationAudio = null
      this.fallbackTts(text)
    }
    const onEnd = () => {
      if (this.narrationAudio === a) this.narrationAudio = null
      this.fireNarrationEnd()
    }
    a.addEventListener('error', onFail, { once: true })
    a.addEventListener('ended', onEnd, { once: true })
    a.play().catch(onFail)
    this.narrationAudio = a
  }

  /** TTS 兜底：有语音合成则按句朗读；否则按估算时长结束，仅留字幕 */
  private fallbackTts(text?: string) {
    const generation = this.narrationGeneration
    const cleanText = (text ?? '').trim()

    if (!this.synth || !cleanText) {
      // 无 TTS 或无文字：按估算时长兜底，结束后触发字幕隐藏
      const ms = cleanText ? estimateDurationMs(cleanText, SCENE_SETTINGS.narration.voiceRate) : 800
      this.fallbackTimer = setTimeout(() => {
        if (generation !== this.narrationGeneration) return
        this.fireNarrationEnd()
      }, ms)
      return
    }

    this.pickVoice()
    for (const sentence of splitSentences(cleanText)) {
      if (generation !== this.narrationGeneration) return
      void this.speakSentence(sentence, generation)
    }
  }

  /** 朗读单句；安全定时器兜底，事件永不触发也能继续流程 */
  private speakSentence(sentence: string, generation: number): Promise<void> {
    const synth = this.synth!
    const rate = SCENE_SETTINGS.narration.voiceRate
    const estimate = estimateDurationMs(sentence, rate) / 1000

    return new Promise<void>((resolve) => {
      let done = false
      const finish = () => {
        if (done) return
        done = true
        clearTimeout(safety)
        this.pendingUtterances.delete(utterance)
        resolve()
      }
      const safety = setTimeout(finish, estimate * 2 + 3)

      const utterance = new SpeechSynthesisUtterance(sentence)
      utterance.lang = 'zh-CN'
      utterance.rate = rate
      if (this.voice) utterance.voice = this.voice
      utterance.onend = finish
      utterance.onerror = (event) => {
        // 被我们中断：立即结束；其余错误留足字幕时长后继续
        if (event.error === 'interrupted' || event.error === 'canceled') finish()
        else setTimeout(finish, estimate * 1000)
      }
      this.pendingUtterances.add(utterance)
      synth.speak(utterance)
    }).then(() => {
      if (generation !== this.narrationGeneration) return
    })
  }

  /** 选声：优先自然 / Google 声，其次同语言变体；voices 异步到达后刷新 */
  private pickVoice() {
    if (!this.synth) return
    const voices = this.synth.getVoices().filter((v) => v.lang.toLowerCase().startsWith('zh'))
    const good = voices.filter((v) => /natural|google|xiaoxiao|yunxi|yunyang/i.test(v.name))
    this.voice = good[0] ?? voices[0] ?? null
  }

  /** 点位讲解占位：上行两音提示（完全无文字场景的轻反馈） */
  playChime() {
    const ctx = this.ensure()
    if (!ctx || !this.master) return
    const now = ctx.currentTime
    ;[523.25, 783.99].forEach((freq, i) => {
      const osc = ctx.createOscillator()
      osc.type = 'triangle'
      osc.frequency.value = freq
      const g = ctx.createGain()
      const t = now + i * 0.12
      g.gain.setValueAtTime(0, t)
      g.gain.linearRampToValueAtTime(0.18, t + 0.02)
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.35)
      osc.connect(g)
      g.connect(this.master!)
      osc.start(t)
      osc.stop(t + 0.4)
    })
  }

  setMuted(muted: boolean) {
    this.muted = muted
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.05)
    if (this.bgmAudio) this.bgmAudio.volume = muted ? 0 : 0.5
    if (this.narrationAudio) this.narrationAudio.volume = muted ? 0 : 1
    // 静音时停掉 TTS 朗读（speechSynthesis 不走 master gain）
    if (muted) this.stopNarration()
  }

  get isMuted() {
    return this.muted
  }

  /** 进入子地图：压低 / 暂停 BGM */
  pauseBgm() {
    if (this.ctx && this.bgmGain) this.bgmGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05)
    if (this.bgmAudio) this.bgmAudio.pause()
  }

  /** 退出子地图：恢复 BGM */
  resumeBgm() {
    if (this.ctx && this.bgmGain) this.bgmGain.gain.setTargetAtTime(0.12, this.ctx.currentTime, 0.1)
    if (this.bgmAudio) this.bgmAudio.play().catch(() => {})
  }
}

export const audio = new AudioManager()
