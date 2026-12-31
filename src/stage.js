import { black, keyX, whites } from './score.js'
import { Hands } from './hands.js'
const clamp = (x) => Math.min(1, Math.max(0, x))
const frac = (x) => x - Math.floor(x)
const rnd = (i) => frac(Math.sin(i * 127.17 + 73) * 43758.5453)
const TAU = Math.PI * 2
const keys = Array.from({ length: 88 }, (_, i) => ({ x: keyX(i + 21), n: i + 21 })).sort(
  (a, b) => black(a.n) - black(b.n),
)
function surface(w, h) {
  const el = document.createElement('canvas')
  el.width = Math.ceil(w)
  el.height = Math.ceil(h)
  return el.getContext('2d')
}
function stops(g, colors) {
  colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v))
  return g
}
function gradient(c, x, y, w, h, ...colors) {
  return stops(c.createLinearGradient(x, y, x + w, y + h), colors)
}
function box(c, x, y, w, h, r, fill) {
  c.fillStyle = fill
  c.beginPath()
  c.roundRect(x, y, w, h, r)
  c.fill()
}
function spot(colors) {
  const c = surface(256, 256)
  c.fillStyle = stops(c.createRadialGradient(128, 128, 0, 128, 128, 128), colors)
  c.fillRect(0, 0, 256, 256)
  return c.canvas
}
const aura = spot(['#ffce64ce', '#ffad3967', '#ef8f1f34', '#c8751916', '#d66b0a08', '#af500000'])
const flame = spot(['#fffef5', '#fff198d0', '#ffbc5265', '#ff8f3423', '#e4500000'])
const shade = spot(['#060302ed', '#070401bc', '#04020171', '#01010125', '#0000'])
function draw(c, img, x, y, w, h, amount = 1) {
  c.globalAlpha = clamp(amount)
  c.drawImage(img, x - w, y - h, w * 2, h * 2)
  c.globalAlpha = 1
}
function glint(c, x, y, w) {
  draw(c, flame, x, y, w, w * 0.054, 0.86)
  draw(c, flame, x, y, w * 0.045, w * 0.68, 0.87)
  draw(c, flame, x, y, w * 0.26, w * 0.26, 0.82)
}
const noteBank = new Map()
function jewel(len, sharp) {
  const h = Math.min(1536, Math.max(28, Math.round(len / 2) * 2))
  const id = h + (sharp ? 0.5 : 0)
  if (noteBank.has(id)) return noteBank.get(id)
  const w = 64,
    c = surface(w, h),
    r = Math.min(h * 0.35, 14)
  box(c, 0, 0, w, h, r, gradient(c, 0, 0, 0, h, '#fff2ce', '#d38a30', '#ffed9a', '#fff2b4'))
  box(
    c,
    1.6,
    1.7,
    w - 3.2,
    h - 3.4,
    r - 1,
    gradient(c, 0, 0, w, 0, '#aa600e', '#ffdf87', '#dc9323', '#a5550a', '#ffe3a1'),
  )
  box(
    c,
    4,
    4,
    w - 8,
    h - 8,
    r - 3,
    gradient(c, 0, 0, 0, h, '#bc7c2b', '#f9c85e', '#ffdd86', '#dc8c23', '#ffd16a'),
  )
  c.save()
  c.beginPath()
  c.roundRect(4, 4, w - 8, h - 8, r - 3)
  c.clip()
  for (let i = 0; i < w * h * 0.74; i++) {
    const x = rnd(i) * w,
      y = rnd(i + 100) * h,
      v = rnd(i + 95)
    c.globalAlpha = 0.28 + 0.7 * rnd(i + 7)
    c.fillStyle = v < 0.48 ? '#834309' : v < 0.76 ? '#fffbd8' : '#fff6bd'
    const sz = 0.7 + 1.55 * rnd(i + 50)
    c.fillRect(x, y, sz, sz)
  }
  c.restore()
  c.lineWidth = 1.65
  c.strokeStyle = '#fff4be'
  c.beginPath()
  c.roundRect(4, 4, w - 8, h - 8, r - 3)
  c.stroke()
  c.fillStyle = gradient(c, 0, 0, 0, h, '#64350944', '#ffefae0a', '#ffd35429', '#ffeba067')
  c.fill()
  if (sharp) {
    c.fillStyle = '#84431144'
    c.fill()
  }
  if (noteBank.size > 250) noteBank.clear()
  noteBank.set(id, c.canvas)
  return c.canvas
}
function natural(c, x, u, h, power = 0) {
  const gap = Math.max(0.82, u * 0.044),
    w = u - gap,
    left = x - w / 2
  const d = power * u * 0.113
  c.save()
  const top = power
    ? ['#fffef6', '#fff8c2', '#ffdf93', '#ffcb67', '#df963b']
    : ['#726e69', '#aaa7a1', '#c3c0b9', '#cdcac3', '#d2cec8']
  box(c, left, 0, w, h + d, u * 0.103, '#71695f')
  box(c, left, 0, w, h - u * 0.15 + d, u * 0.09, gradient(c, x, 0, 0, h, ...top))
  box(
    c,
    left,
    1,
    w,
    h - u * 0.17 + d,
    u * 0.08,
    gradient(c, left, 0, w, 0, '#17110d46', '#fffffe04', '#ffffff0f', '#ffffff00', '#28211926'),
  )
  c.fillStyle = '#fffde6a0'
  c.fillRect(left + 1, h - u * 0.21 + d, w - 2, 0.7)
  c.fillStyle = '#fdf9e34f'
  c.fillRect(left + 0.3, 0, 0.64, h - u * 0.2 + d)
  c.restore()
}
function accidental(c, x, u, h, power = 0) {
  const w = u * 0.585,
    y = h * 0.652 + power * u * 0.13
  const r = u * 0.077
  c.save()
  const sh = power ? '#361d09' : '#080605'
  c.shadowBlur = u * 0.27
  c.shadowColor = '#130d08bd'
  c.shadowOffsetX = u * 0.115
  c.shadowOffsetY = u * 0.156
  box(c, x - w * 0.53, -0.2, w * 1.06, y, r, sh)
  c.shadowColor = 'transparent'
  box(
    c,
    x - w * 0.5,
    0,
    w,
    y - u * 0.025,
    r,
    gradient(c, x, 0, 0, y, '#0a0908', power ? '#c47623' : '#2e2c2b', '#080707'),
  )
  box(
    c,
    x - w * 0.405,
    -1,
    w * 0.81,
    y - u * 0.42,
    r * 0.83,
    gradient(
      c,
      x - w * 0.4,
      0,
      w * 0.8,
      0,
      ...(power
        ? ['#96561e', '#fce8a3', '#f2b947', '#b56714']
        : ['#242222', '#100f10', '#080809', '#151416']),
    ),
  )
  box(
    c,
    x - w * 0.405,
    0,
    w * 0.81,
    y - u * 0.42,
    r * 0.83,
    gradient(c, x, 0, 0, y, '#0007', '#5552510a', '#d6ccba15', '#ffffff01', '#05040046'),
  )
  box(
    c,
    x - w * 0.42,
    y - u * 0.46,
    w * 0.84,
    u * 0.13,
    r,
    gradient(c, x, y - u * 0.46, 0, u * 0.13, '#fdf0cf44', '#ffffff0b', '#0004'),
  )
  c.fillStyle = '#ffefd539'
  c.fillRect(x - w * 0.42, 0, 0.63, y - u * 0.52)
  c.restore()
}
export class Stage {
  constructor() {
    this.canvas = document.querySelector('#scene')
    this.c = this.canvas.getContext('2d', { alpha: false })
    this.hands = new Hands(document.querySelector('#hands'))
    this.showHands = this.hands.ready
    this.fx = true
    this.resize()
  }
  resize(minKeys = this.minKeys ?? 33) {
    this.minKeys = minKeys
    const { clientWidth: w, clientHeight: h } = this.canvas
    const d = Math.min(2, devicePixelRatio || 1)
    const count = Math.min(52, Math.max(minKeys, Math.round((54 * w) / h / 1.6)))
    const origin = Math.min(7, Math.round((52 - count) * (minKeys > 33 ? 0.5 : 0.36)))
    const u = w / count
    const kh = Math.min(u * 6.32, h * 0.245)
    const line = Math.min(
      h * (w / h < 0.78 ? 0.67 : 0.581),
      h - kh - Math.max(h * 0.158, w < 600 && h > w ? 150 : 83),
    )
    const rail = Math.max(4, u * 0.31)
    Object.assign(this, { w, h, d, u, kh, origin, rail, line })
    this.canvas.width = Math.round(w * d)
    this.canvas.height = Math.round(h * d)
    this.c.setTransform(d, 0, 0, d, 0, 0)
    this.hands.resize(this)
    const bg = surface(w * d, h * d)
    bg.scale(d, d)
    bg.fillStyle = gradient(bg, 0, 0, 0, line, '#08090b', '#0d0d0f', '#0c0c0d', '#070708')
    bg.fillRect(0, 0, w, h)
    draw(bg, aura, w * 0.48, line * 0.92, w * 0.57, line * 1.13, 0.053)
    for (let i = 0; i < 8; i++) {
      let x = (2 + i * 7 - origin) * u
      bg.fillStyle = gradient(bg, x, 0, 0, line, '#d8c09e05', '#eedcc51b', '#efe4d827')
      bg.fillRect(x - 0.6, 0, 1.2, line)
    }
    bg.fillStyle = gradient(bg, 0, 0, w, 0, '#0008', '#0000', '#0000', '#0000', '#0006')
    bg.fillRect(0, 0, w, line)
    bg.fillStyle = '#040404'
    bg.fillRect(0, line, w, h - line)
    bg.fillStyle = gradient(
      bg,
      0,
      line,
      0,
      rail,
      '#463e35',
      '#141418',
      '#292725',
      '#4a4644',
      '#060607',
      '#671817',
    )
    bg.fillRect(0, line, w, rail + 0.7)
    bg.fillStyle = gradient(
      bg,
      0,
      line,
      w,
      0,
      '#0009',
      '#ffe5b51a',
      '#f9eee72a',
      '#f4e9e517',
      '#000a',
    )
    bg.fillRect(0, line, w, rail * 0.7)
    const c = surface(w * d, (rail + kh + u) * d)
    c.scale(d, d)
    c.translate(0, rail)
    for (const n of whites) natural(c, (keyX(n) - origin) * u, u, kh)
    this.naturals = c.canvas
    const b = surface(w * d, (rail + kh + u) * d)
    b.scale(d, d)
    b.translate(0, rail)
    keys.filter((k) => black(k.n)).forEach((k) => accidental(b, (k.x - origin) * u, u, kh))
    this.accidentals = b.canvas
    this.bg = bg.canvas
  }
  keyAt(x, y) {
    const { line, rail, kh, u, origin } = this
    y -= line + rail
    if (y < 0 || y > kh) return
    x = x / u + origin
    return (
      (y < kh * 0.652 && keys.find((k) => black(k.n) && Math.abs(x - k.x) < 0.31)) ||
      keys.find((k) => !black(k.n) && Math.floor(x) === Math.floor(k.x))
    )
  }
  keyboard(lit, poses) {
    const { c, u, line, rail, kh, w, d, origin } = this
    c.save()
    c.translate(0, line + rail)
    const layer = (el) => c.drawImage(el, 0, -rail, w, el.height / d)
    layer(this.naturals)
    for (const e of lit)
      if (!black(e.n)) {
        c.globalAlpha = e.power
        natural(c, (e.x - origin) * u, u, kh, e.power)
        c.globalAlpha = 1
      }
    c.fillStyle = gradient(c, 0, 0, 0, kh * 0.21, '#100906a8', '#23160823', '#21180000')
    c.fillRect(0, 0, w, kh * 0.21)
    layer(this.accidentals)
    for (const e of lit)
      if (black(e.n)) {
        c.globalAlpha = e.power
        accidental(c, (e.x - origin) * u, u, kh, e.power)
        c.globalAlpha = 1
      }
    c.fillStyle = gradient(c, 0, 0, w, 0, '#100c0b60', '#0002', '#0001', '#0002', '#100b0b60')
    c.fillRect(0, 0, w, kh + 0.16 * u)
    c.fillStyle = gradient(
      c,
      0,
      kh + 0.06 * u,
      w,
      0,
      '#000',
      '#5c5141',
      '#161513',
      '#564b41',
      '#000',
    )
    c.fillRect(0, kh + 0.18 * u, w, 1)
    c.globalCompositeOperation = 'lighter'
    for (const e of lit) {
      let x = (e.x - origin) * u
      draw(c, aura, x, kh * 0.21, u * 2.8, kh * 0.99, e.power * 0.53)
      draw(c, flame, x, 0, u * 0.9, kh * 0.86, e.power * 0.39)
    }
    c.globalCompositeOperation = 'source-over'
    for (const pose of poses) {
      const [x, y] = pose[0]
      // The broad light comes from the player's right. The raised
      // palm casts a softer, longer shadow than the contacting pads.
      draw(c, shade, (x - 0.54) * u, kh - (y - 0.14) * u, u * 4.15, u * 4.5, 0.85)
      for (let j = 1; j < pose.length; j++) {
        // A lifted finger casts a larger, softer shadow. Contact occlusion
        // tightens around the pad as it touches the key.
        const [px, py, z, kx, ky, press] = pose[j]
        const height = Math.max(0, z - 0.2)
        c.save()
        c.translate(
          (px + kx) * 0.5 * u - u * (0.23 + 0.27 * height),
          kh - (py + ky) * 0.5 * u + u * (0.115 + 0.135 * height),
        )
        c.rotate(Math.atan2(px - kx, py - ky))
        draw(
          c,
          shade,
          0,
          0,
          u * (0.94 + height * 0.34),
          u * (1.05 + Math.hypot(px - kx, py - ky) * 0.62),
          0.61 - height * 0.155,
        )
        c.restore()
        draw(
          c,
          shade,
          (px - 0.085 - 0.22 * height) * u,
          kh - py * u + 0.038 * u,
          u * (0.59 + 0.27 * height),
          u * (0.65 + 0.22 * height),
          0.35 + 0.43 * press,
        )
      }
    }
    c.restore()
  }
  spark(c, x, y, u, p, age, seed, t) {
    c.globalCompositeOperation = 'lighter'
    draw(c, aura, x, y, u * 7.5, u * 9.2, p * 0.59)
    draw(c, aura, x, y, u * 3.25, u * 4.4, p * 0.94)
    draw(c, flame, x, y, u * 4.2, u * 0.28, p)
    draw(c, flame, x, y, u * 1.48, u * 2.21, p)
    draw(c, flame, x, y, u * 0.56, u * 0.56, p)
    if (!this.fx) return
    for (let i = 0; i < 51; i++) {
      const a = seed + i * 25.7,
        b = rnd(a),
        r = rnd(a + 1)
      const life = frac(age * (0.68 + b * 0.7) + r),
        ph = rnd(a + 2) * TAU
      const dx = (rnd(a + 3) - 0.5) * (0.61 + life * 2.96) + 0.25 * Math.cos(t * 3 + ph) * life
      const dy = life * (1.02 + b ** 2 * 5.45)
      const px = x + u * dx,
        py = y - u * dy
      if (i < 19) {
        draw(c, flame, px, py, u * 0.185, u * (0.39 + 0.85 * r), p * (1 - life) ** 2.9 * 0.91)
      }
      const rad = u * (0.013 + 0.03 * r)
      const opacity = p * (1 - life) ** 1.8
      draw(c, flame, px, py, rad * 5, rad * 6, opacity * 0.55)
      c.fillStyle = 'rgba(255,223,127,' + opacity + ')'
      c.beginPath()
      c.ellipse(px, py, rad, rad * (1 + b), dx * 0.3, 0, TAU)
      c.fill()
    }
  }
  frame(piece, time, motion, manual) {
    if (piece !== this.piece) {
      this.piece = piece
      const minKeys = piece.events.some((e) => e.x < 4.5 || e.x > 47.5)
        ? 52
        : piece.events.some((e) => e.x >= 40 || e.x < 7.5)
          ? 44
          : 33
      this.longest = piece.events.reduce((max, e) => Math.max(max, e.dur), 0)
      if (minKeys !== this.minKeys) this.resize(minKeys)
    }
    const { c, w, h, d, line, rail, u, kh, origin } = this
    const scale = line / (w / h < 1 ? 6.25 : 4.64)
    const lit = []
    c.globalCompositeOperation = 'source-over'
    c.drawImage(this.bg, 0, 0, w, h)
    c.save()
    c.beginPath()
    c.rect(0, 0, w, line)
    c.clip()
    if (this.fx) {
      c.globalCompositeOperation = 'lighter'
      for (let i = 1; i <= 132; i++) {
        const xx = w * rnd(i + 40) + Math.sin(i + motion * 0.33) * 8,
          yy = line * frac(rnd(i * 1.2) - motion * 0.018)
        const v = rnd(i + 11)
        draw(c, flame, xx, yy, 1 + v * 3, 1 + v * 3, v * 0.37 * (yy / line) ** 0.9)
      }
    }
    // Locate just the notes close enough to be on screen, even on long scores.
    let start = 0,
      end = piece.events.length
    while (start < end) {
      const mid = (start + end) >> 1
      if (piece.events[mid].at < time - this.longest - 0.7) start = mid + 1
      else end = mid
    }
    while (end < piece.events.length && piece.events[end].at <= time + (line + 2) / scale) end++
    const visible = piece.events.slice(start, end)
    for (const e of manual) visible.push(e)
    for (const e of visible) {
      const dt = e.at - time,
        age = -dt
      if (dt * scale > line + 2 || age > e.dur + 0.68) continue
      const x = (e.x - origin) * u,
        y = line - dt * scale
      const sharp = black(e.n),
        b = u * (sharp ? 0.59 : 0.81)
      if (dt <= 0) {
        // Fade the key itself sooner than the embers above it so a
        // previous strike doesn't look like another depressed key.
        const tail = Math.max(0, age - e.dur)
        lit.push({
          ...e,
          power: clamp(1 - tail / 0.145) ** 2,
          glow: clamp(1 - tail / 0.41) ** 3,
          age,
        })
      }
      if (e.manual || age >= e.dur) continue
      const len = Math.max(b * 0.66, scale * e.dur - 2.6)
      c.globalCompositeOperation = 'lighter'
      draw(c, aura, x, y - len * 0.49, b * 2.6, len * 0.86 + b * 2.4, 0.16 + clamp(y / line) * 0.12)
      c.globalCompositeOperation = 'source-over'
      c.globalAlpha = 0.38 + 0.62 * clamp((y / line) * 1.18)
      c.drawImage(jewel((len / b) * 64, sharp), x - b * 0.5, y - len, b, len)
      c.globalAlpha = 1
      if (this.fx) {
        c.globalCompositeOperation = 'lighter'
        const phase = motion * 2.3 + e.n + e.at * 7
        draw(
          c,
          flame,
          x,
          y - len * (0.5 + 0.36 * Math.sin(phase * 0.62)),
          b * 0.72,
          b * 1.4,
          0.38 * clamp(y / line),
        )
        c.globalAlpha = 1
        if (Math.cos(phase) > 0.42)
          glint(
            c,
            x + b * (rnd(e.at) > 0.45 ? 0.46 : -0.46),
            y - len * (0.15 + 0.7 * rnd(e.n)),
            b * (Math.cos(phase) - 0.4) * 1.65,
          )
      }
    }
    c.globalCompositeOperation = 'source-over'
    c.fillStyle = gradient(c, 0, 0, 0, line * 0.24, '#070708db', '#08080956', '#0b0a0c00')
    c.fillRect(0, 0, w, line * 0.24)
    c.restore()
    const poses = this.showHands ? this.hands.frame(piece, time, lit, this) : []
    this.keyboard(lit, poses)
    for (const e of lit)
      this.spark(c, (e.x - origin) * u, line + rail * 0.32, u, e.glow, e.age, e.n * 21.7, motion)
    c.globalCompositeOperation = 'source-over'
    c.fillStyle = gradient(c, 0, h * 0.87, 0, h * 0.13, '#01010100', '#020202')
    c.fillRect(0, h * 0.87, w, h * 0.13)
  }
}
