/**
 * 音频闭环：
 * - BGM：优先播放授权真人音频（setBgmTrack 挂载 URL，循环）；未挂载时回退
 *   WebAudio 程序化持续氛围双音。
 * - 点位讲解：playNarration 按点位 id 加载真人讲解音频；素材缺失或加载失败
 *   自动回退上行提示音（chime）。
 * - 静音开关；子地图进出暂停 / 恢复 BGM。
 *
 * 授权素材约定（目录前缀见 config/assets.ts 的 ASSET_DIRS）：
 *   BGM       -> audio/bgm.wav（setBgmTrack 传入 assetUrl(ASSET_DIRS.audio + '/bgm.wav')）
 *   点位讲解  -> audio/narration/{spotId}.wav
 * 素材就位前无需改动主流程，全部走程序化占位回退。
 */

import { assetUrl, ASSET_DIRS } from '../config/assets'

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
  /** 讲解结束（自然播完 / 停止 / 失败）回调，供字幕条隐藏 */
  private narrationEndHandlers: (() => void)[] = []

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

  /** 注册讲解结束回调（自然播完 / 停止 / 失败均触发一次） */
  onNarrationEnd(handler: () => void) {
    this.narrationEndHandlers.push(handler)
  }

  private fireNarrationEnd() {
    const handlers = this.narrationEndHandlers
    this.narrationEndHandlers = []
    handlers.forEach((h) => h())
  }

  /** 停止并释放当前点位讲解音频（退出子地图 / 返回选角 / 切换点位时调用） */
  stopNarration() {
    if (this.narrationAudio) {
      this.narrationAudio.pause()
      this.narrationAudio.removeAttribute('src')
      this.narrationAudio.load()
      this.narrationAudio = null
    }
    this.fireNarrationEnd()
  }

  /** 点位真人讲解：按点位 id 加载；素材缺失/失败回退提示音 */
  playNarration(spotId: string, audioUrl?: string) {
    this.stopNarration()
    const url = audioUrl || assetUrl(`${ASSET_DIRS.narration}/${spotId}.wav`)
    const a = new Audio()
    a.src = url
    a.volume = 1
    const onFail = () => {
      this.playChime()
      // 失败段不再保留引用，避免无效 Audio 对象残留
      if (this.narrationAudio === a) this.narrationAudio = null
      this.fireNarrationEnd()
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

  /** 点位讲解占位：上行两音提示 */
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
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.05)
    }
    if (this.bgmAudio) this.bgmAudio.volume = muted ? 0 : 0.5
    if (this.narrationAudio) this.narrationAudio.volume = muted ? 0 : 1
  }

  get isMuted() {
    return this.muted
  }

  /** 进入子地图：压低 / 暂停 BGM */
  pauseBgm() {
    if (this.ctx && this.bgmGain) this.bgmGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1)
    if (this.bgmAudio) this.bgmAudio.pause()
  }

  /** 退出子地图：恢复 BGM */
  resumeBgm() {
    if (this.ctx && this.bgmGain) this.bgmGain.gain.setTargetAtTime(0.12, this.ctx.currentTime, 0.1)
    if (this.bgmAudio) this.bgmAudio.play().catch(() => {})
  }
}

export const audio = new AudioManager()
