import grand from './grand.json'
// CC0 Kawai Grand, VCSL (Versilian Studios), isolated velocity-2 strikes.
// Decode in advance, with modal-only voices available during startup.
const roots = Object.keys(grand).map(Number)
const bank = new Map()
const decode = new OfflineAudioContext(2, 1, 32000)
export const ready = Promise.all(
  roots.map(async (root) => {
    const bytes = Uint8Array.from(atob(grand[root][1]), (c) => c.charCodeAt(0))
    try {
      bank.set(root, await decode.decodeAudioData(bytes.buffer))
    } catch {}
  }),
)

// Modal piano. Precompute a string bank on demand at half rate, then use
// Web Audio's interpolating buffer sources and filters for each hammer.
const rate = 24000,
  size = 65536
const wave = Float32Array.from({ length: size }, (_, k) => Math.sin((k * 2 * Math.PI) / size))
const hz = (n) => 440 * 2 ** ((n - 69) / 12)
const cache = new Map()
function random(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 2147483648 - 1
  }
}
function string(ctx, n) {
  if (cache.has(n)) return cache.get(n)
  const f = hz(n) * (1 + 0.00000006 * (n - 60) ** 3)
  const seconds = Math.max(2.2, Math.min(9, 6 * (260 / f) ** 0.45))
  const buf = ctx.createBuffer(1, Math.floor(seconds * rate), rate)
  const samples = buf.getChannelData(0)
  const rand = random(n * 37 + 73)
  const B = 0.000118 + 0.00000045 * (n - 51) ** 2 + 0.00075 * Math.max(0, (n - 74) / 22) ** 3
  const scale = Math.min(1.12, Math.max(0.72, (240 / f) ** 0.115))
  for (let k = 1; k <= Math.min(44, 10400 / f); k++) {
    const freq = k * f * Math.sqrt((1 + B * k * k) / (1 + B))
    if (freq >= 10800) break
    // Hammer position damps the eighth partial. Bass fundamentals radiate weakly.
    const hammer = 0.1 + 0.9 * Math.abs(Math.sin(0.39 * k)) ** 0.74
    const wood = Math.min(1, (freq / 118) ** 1.55) * (1 + 0.14 * Math.sin(freq / 56) + 0.1 * rand())
    const amp =
      (scale * wood * hammer * (k === 1 ? 1.92 : 1.45)) / k ** 1.38 / (1 + (freq / 4300) ** 2)
    const decay = (0.53 + f / 535) * (0.88 + 0.138 * k ** 1.18) * (1 + 0.13 * rand())
    const step = (freq * size) / rate,
      split = step * (0.00064 + 0.00022 * rand())
    const phase = size * (0.15 * rand() + 0.013 * k)
    const damp = Math.exp(-decay / rate),
      fast = Math.exp(-(1.6 * decay + 1.7) / rate)
    let a = 0.56 * amp,
      b = 0.44 * amp
    const limit = Math.min(samples.length, Math.ceil((rate * 9) / decay))
    for (let i = 0; i < limit; i++) {
      const p = phase + i * step
      samples[i] += a * wave[(p - i * split) & 65535] + b * wave[(p + i * split) & 65535]
      a *= damp
      b *= fast
    }
  }
  // Short wooden knock and hammer felt.
  let low = 0,
    high = 0
  const rise = rate * (0.002 + 1.25 / (f + 220))
  for (let i = 0; i < rate * 0.18; i++) {
    const t = i / rate
    low += 0.29 * (rand() - low)
    high += 0.065 * (low - high)
    const strike = (0.104 * (low - high) + 0.09 * high) * Math.exp(-t * 96)
    const knock =
      (0.031 * Math.sin(2 * Math.PI * 138 * t) + 0.022 * Math.sin(2 * Math.PI * 237 * t)) *
      Math.exp(-t * 43)
    samples[i] = (samples[i] + strike + knock) * Math.min(1, i / rise) ** 0.68
  }
  for (let i = 1; i <= 2400; i++) samples[samples.length - i] *= i / 2400
  cache.set(n, buf)
  return buf
}
function hall(ctx) {
  const ir = ctx.createBuffer(2, Math.floor(ctx.sampleRate * 2.8), ctx.sampleRate)
  for (let c = 0; c < 2; c++) {
    let s = 0
    const r = random(57 + c),
      data = ir.getChannelData(c)
    for (let i = 0; i < data.length; i++) {
      let t = i / ctx.sampleRate - 0.021
      if (t < 0) continue
      s += 0.35 * (r() - s)
      data[i] = s * Math.exp(-t * 2.58) * Math.min(1, t * 68)
    }
  }
  return ir
}
export class Piano {
  constructor(ctx, output) {
    this.ctx = ctx
    this.master = ctx.createGain()
    // Leave ordinary strikes linear. Round off only the peaks created
    // when many strings and the room tail coincide in a loud chord.
    const pad = ctx.createGain(),
      peaks = ctx.createWaveShaper()
    pad.gain.value = 0.25
    peaks.curve = Float32Array.from({ length: 8193 }, (_, i) => {
      const x = (i - 4096) / 1024
      const excess = Math.abs(x) - 0.78
      return excess <= 0 ? x : Math.sign(x) * (0.78 + 0.18 * Math.tanh(excess / 0.18))
    })
    this.master.connect(pad).connect(peaks).connect(output)
    this.room = ctx.createConvolver()
    this.room.buffer = hall(ctx)
    const wet = ctx.createGain()
    wet.gain.value = 0.32
    this.room.connect(wet).connect(this.master)
    this.reset()
  }
  reset() {
    const ctx = this.ctx,
      now = ctx.currentTime
    if (this.bus) {
      this.bus.gain.setTargetAtTime(0, now, 0.009)
      for (const source of this.live) source.stop(now + 0.065)
    }
    this.live = new Set()
    this.bus = ctx.createGain()
    this.bus.connect(this.master)
    this.bus.connect(this.room)
  }
  volume(value) {
    this.master.gain.setTargetAtTime(1.18 * value ** 1.3, this.ctx.currentTime, 0.012)
  }
  play(e, when, speed = 1, manual = false) {
    const ctx = this.ctx
    const src = ctx.createBufferSource()
    src.buffer = string(ctx, e.n)
    const t = Math.max(ctx.currentTime, when)
    const offset = t - when
    if (offset >= src.buffer.duration) return
    const env = ctx.createGain(),
      tone = ctx.createBiquadFilter(),
      pan = ctx.createStereoPanner()
    pan.pan.value = Math.min(0.74, Math.max(-0.74, (e.n - 60) * 0.015))
    tone.type = 'lowpass'
    tone.Q.value = -3
    tone.frequency.value = Math.min(12500, 480 + 5900 * e.v ** 2 + hz(e.n) * 2)
    src.connect(tone).connect(env).connect(pan).connect(this.bus)
    const root = roots.reduce((best, r) => (Math.abs(e.n - r) < Math.abs(e.n - best) ? r : best))
    let sample
    if (bank.has(root)) {
      sample = ctx.createBufferSource()
      sample.buffer = bank.get(root)
      const ratio = grand[root][0] * 2 ** ((e.n - root) / 12)
      sample.playbackRate.value = ratio
      sample.connect(tone)
      sample.start(t, Math.min(sample.buffer.duration, offset * ratio))
      const resonator = ctx.createGain()
      resonator.gain.value = 0.077
      src.disconnect()
      src.connect(resonator).connect(tone)
    }
    const vol = (sample ? 0.68 : 0.33) * (e.v * (e.balance ?? 1)) ** 1.31
    env.gain.setValueAtTime(offset > 0.025 ? 0 : vol, t)
    if (offset > 0.025) env.gain.linearRampToValueAtTime(vol, t + 0.016)
    src.start(t, offset)
    const release = (end) => {
      end = Math.max(t + 0.02, end)
      // Wound bass strings settle more slowly. Let the undamped high
      // treble ring through a short key release.
      const damping = e.n >= 90 ? 0.19 : 0.055 + 0.065 * Math.max(0, (88 - e.n) / 67)
      env.gain.setTargetAtTime(0, end, damping)
      src.stop(end + damping * 7)
      sample?.stop(end + damping * 7)
    }
    if (!manual) release(when + (e.pedal - e.at) / speed)
    const live = this.live
    if (sample) {
      live.add(sample)
      sample.onended = () => live.delete(sample)
    }
    live.add(src)
    src.onended = () => live.delete(src)
    return () => release(ctx.currentTime)
  }
}
