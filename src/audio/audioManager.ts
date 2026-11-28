/**
 * 音频最小闭环（占位实现，无外部音频素材）：
 * - BGM：WebAudio 程序化持续氛围双音，首次用户交互后启动。
 * - 点位讲解：进入/打开点位时播放上行提示音（占位，后续替换真人讲解音频）。
 * - 静音开关；子地图进出暂停 / 恢复 BGM。
 */

class AudioManager {
  private ctx: AudioContext | null = null
  private master: GainNode | null = null
  private bgmGain: GainNode | null = null
  private bgmNodes: OscillatorNode[] = []
  private started = false
  private muted = false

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
    if (this.started || !this.ctx || !this.bgmGain) return
    this.started = true
    // 柔和持续双音氛围垫底（占位 BGM）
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
  }

  get isMuted() {
    return this.muted
  }

  /** 进入子地图：压低 BGM */
  pauseBgm() {
    if (this.ctx && this.bgmGain) this.bgmGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1)
  }

  /** 退出子地图：恢复 BGM */
  resumeBgm() {
    if (this.ctx && this.bgmGain) this.bgmGain.gain.setTargetAtTime(0.12, this.ctx.currentTime, 0.1)
  }
}

export const audio = new AudioManager()
