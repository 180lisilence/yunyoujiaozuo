/**
 * 本地合成一段国风氛围 BGM（无外部音频素材时的兜底成品）。
 * 输出 44100Hz / 单声道 / 16bit PCM WAV 到 public/audio/bgm.wav。
 * 结构：五声和弦垫底 + 缓慢呼吸包络 + 零星琶音点缀 + 轻回声。
 * 用法：node tools/audio/make_bgm.mjs
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SR = 44100
const DUR = 60
const N = SR * DUR

// 五声音阶（C 宫）
const CHORD = [261.63, 329.63, 392.0] // C4 E4 G4
const SCALE = [523.25, 587.33, 659.25, 783.99, 880.0] // C5 D5 E5 G5 A5

const out = new Float32Array(N)

// 垫底和弦 + 呼吸包络
for (let i = 0; i < N; i++) {
  const t = i / SR
  let pad = 0
  for (const f of CHORD) pad += Math.sin(2 * Math.PI * f * t)
  pad /= CHORD.length
  const breath = 0.75 + 0.25 * Math.sin((2 * Math.PI * t) / 8)
  out[i] += pad * 0.16 * breath
}

// 零星琶音：每 0.6 秒拨一个音，短衰减
const noteLen = 0.6
for (let k = 0; k * noteLen < DUR; k++) {
  const f = SCALE[k % SCALE.length]
  const start = Math.floor(k * noteLen * SR)
  const len = Math.floor(noteLen * SR)
  for (let j = 0; j < len && start + j < N; j++) {
    const t = j / SR
    const env = Math.exp(-3.5 * t)
    out[start + j] += Math.sin(2 * Math.PI * f * t) * 0.08 * env
  }
}

// 轻回声：叠加 0.25s 延迟的衰减副本
const echoDelay = Math.floor(0.25 * SR)
for (let i = echoDelay; i < N; i++) {
  out[i] += out[i - echoDelay] * 0.18
}

// 归一化，避免爆音
let peak = 0
for (const v of out) peak = Math.max(peak, Math.abs(v))
const gain = peak > 0 ? 0.9 / peak : 1
for (let i = 0; i < N; i++) out[i] *= gain

// 写 WAV
function writeWav(samples, sr) {
  const dataLen = samples.length * 2
  const buf = Buffer.alloc(44 + dataLen)
  buf.write('RIFF', 0)
  buf.writeUInt32LE(36 + dataLen, 4)
  buf.write('WAVE', 8)
  buf.write('fmt ', 12)
  buf.writeUInt32LE(16, 16)
  buf.writeUInt16LE(1, 20) // PCM
  buf.writeUInt16LE(1, 22) // 单声道
  buf.writeUInt32LE(sr, 24)
  buf.writeUInt32LE(sr * 2, 28)
  buf.writeUInt16LE(2, 32)
  buf.writeUInt16LE(16, 34)
  buf.write('data', 36)
  buf.writeUInt32LE(dataLen, 40)
  let o = 44
  for (const s of samples) {
    const v = Math.max(-1, Math.min(1, s))
    buf.writeInt16LE(Math.round(v * 32767), o)
    o += 2
  }
  return buf
}

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const outDir = path.resolve(__dirname, '../../public/audio')
fs.mkdirSync(outDir, { recursive: true })
const outPath = path.join(outDir, 'bgm.wav')
fs.writeFileSync(outPath, writeWav(out, SR))
console.log('BGM_WRITTEN', outPath, fs.statSync(outPath).size, 'bytes')
