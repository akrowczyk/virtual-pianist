import { navigationText } from './src/navigation.js'
import { PDFName, PDFRawStream, decodePDFRawStream } from 'pdf-lib'

const lookup = (obj, key) => obj?.lookup?.(PDFName.of(key))
function decode(stream) {
  try {
    return Buffer.from(decodePDFRawStream(stream).decode()).toString('latin1')
  } catch {
    // Skip the optional cleanup for stream filters unsupported by pdf-lib.
    return ''
  }
}

function fontsOf(page) {
  const fonts = lookup(page.node.Resources(), 'Font')
  return (fonts?.keys?.() || []).map((key) => {
    const font = fonts.lookup(key)
    return { key: key.decodeText(), name: lookup(font, 'BaseFont')?.decodeText?.() || '', font }
  })
}

export function hasMusicFont(page) {
  return fontsOf(page).some(({ name }) => /(?:^|\+)(?:MScore|Bravura|Leland|Gonville)$/.test(name))
}

// Only skip a small, centered cover graphic, never a full-page scan.
export function graphicCover(page) {
  const stream = page.node.Contents()
  if (!(stream instanceof PDFRawStream) || stream.getContentsSize() > 8192 || hasMusicFont(page))
    return false
  const data = decode(stream)
  const image = data.match(/([\d.]+) 0 0 ([\d.]+) ([\d.]+) ([\d.]+) cm\s+\/(\w+) Do/)
  if (!image || (data.match(/\bDo\b/g) || []).length !== 1 || /\b(?:l|S|f|c)\b/.test(data))
    return false
  const obj = lookup(lookup(page.node.Resources(), 'XObject'), image[5])
  if (lookup(obj?.dict, 'Subtype')?.decodeText?.() !== 'Image') return false
  const { width, height } = page.getSize()
  const [, w, h, x, y] = image.map(Number)
  return (
    w < width * 0.6 &&
    h < height * 0.8 &&
    x > width * 0.15 &&
    y > height * 0.1 &&
    x + w < width * 0.85 &&
    y + h < height * 0.9
  )
}

// MuseScore embeds a subset of each font. Resolve the glyph codes through
// that PDF's ToUnicode map, since code 3 does not necessarily mean digit 3.
function glyphs(font, kind = 'digits') {
  const stream = lookup(font, 'ToUnicode')
  const result = new Map()
  if (!(stream instanceof PDFRawStream)) return result
  const cmap = decode(stream)
  const [min, max] = kind === 'music' ? [0xe045, 0xe500] : kind === 'text' ? [32, 126] : [48, 57]
  const add = (key, code) => {
    if (code >= min && code <= max) result.set(key, kind === 'digits' ? code - 48 : code)
  }
  for (const [, block] of cmap.matchAll(/beginbfrange([\s\S]*?)endbfrange/g)) {
    for (const [, start, end, values] of block.matchAll(
      /<([\da-f]+)>\s*<([\da-f]+)>\s*(\[[^\]]*\]|<[\da-f]+>)/gi,
    )) {
      const base = parseInt(start, 16)
      if (values.startsWith('[')) {
        let i = base
        for (const [, v] of values.matchAll(/<([\da-f]+)>/gi)) add(i++, parseInt(v, 16))
      } else {
        const code = parseInt(values.slice(1), 16)
        const last = Math.min(max, code + parseInt(end, 16) - base)
        for (let n = Math.max(code, min); n <= last; n++) add(base + n - code, n)
      }
    }
  }
  for (const [, block] of cmap.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
    for (const [, key, v] of block.matchAll(/<([\da-f]+)>\s*<([\da-f]+)>/gi))
      add(parseInt(key, 16), parseInt(v, 16))
  return result
}

// Finger numbers, especially 3 and 5, can be interpreted as tuplets.
// Only suppress isolated digits from a dense set in the same upright font
// and size. Preserve italic tuplet numbers, music symbols and tempo marks.
export function stripFingerings(page) {
  const stream = page.node.Contents()
  if (!(stream instanceof PDFRawStream) || !hasMusicFont(page)) return 0
  const fonts = new Map()
  for (const { key, name, font } of fontsOf(page))
    if (/(?:^|\+)FreeSerif$/.test(name)) fonts.set(key, glyphs(font))
  if (!fonts.size) return 0
  const data = decode(stream)
  const single =
    /\bBT\s+\/(\w+)\s+([\d.]+)\s+Tf\s+(?:[-.\d]+\s+){6}Tm\s+<([\da-fA-F]+)>\s+Tj\s+ET\b/g
  const groups = new Map()
  for (const match of data.matchAll(single)) {
    const [, font, size, glyph] = match
    const n = fonts.get(font)?.get(parseInt(glyph, 16))
    if (n == null) continue
    const id = font + '/' + size
    if (!groups.has(id)) groups.set(id, [])
    groups.get(id).push([match.index, n])
  }
  const remove = new Set()
  const dense = new Map()
  for (const [id, group] of groups) {
    const fingering = group.filter(([, n]) => n >= 1 && n <= 5)
    const values = new Set(fingering.map(([, n]) => n))
    if (fingering.length < 16 || values.size < 4 || fingering.length < group.length * 0.95) continue
    const [font, size] = id.split('/')
    dense.set(font, Math.max(dense.get(font) || 0, Number(size)))
    for (const [index] of fingering) remove.add(index)
  }
  if (!remove.size) return 0
  // Stacked fingerings over chords sometimes use a second, smaller size.
  // Require corroborating finger digits, never a lone series of triplet 3s.
  for (const [id, group] of groups) {
    const [font, size] = id.split('/')
    const values = new Set(group.map(([, n]) => n))
    if (
      !(Number(size) < dense.get(font)) ||
      group.length < 4 ||
      !values.has(3) ||
      !(values.has(4) || values.has(5)) ||
      Math.min(...values) < 1 ||
      Math.max(...values) > 5
    )
      continue
    for (const [index] of group) remove.add(index)
  }
  const cleaned = data.replace(single, (match, font, size, glyph, index) =>
    remove.has(index) ? '' : match,
  )
  const context = page.doc.context
  page.node.set(
    PDFName.of('Contents'),
    context.register(context.flateStream(Buffer.from(cleaned, 'latin1'))),
  )
  return remove.size
}

// A conservative second reading of MuseScore's vector print stream. Only
// interpret isolated glyphs and straight, axis-aligned barlines.
export function staffLayout(page) {
  const stream = page.node.Contents()
  if (!(stream instanceof PDFRawStream) || !hasMusicFont(page)) return []
  const fonts = new Map(),
    italic = new Set()
  for (const { key, name, font } of fontsOf(page))
    if (/(?:^|\+)(?:MScore|Bravura|Leland|Gonville)$/.test(name))
      fonts.set(key, glyphs(font, 'music'))
    else if (/(?:^|\+)(?:FreeSerif|TimesNewRoman|Edwin)/.test(name)) {
      const face = glyphs(font, 'text')
      if (/Italic/.test(name)) italic.add(face)
      fonts.set(key, face)
    }
  const labels = [],
    threes = [],
    words = [],
    curves = []
  let word = ''
  const symbols = [],
    lines = [],
    stack = []
  let matrix = [1, 1, 0, 0],
    start,
    pos,
    font,
    size
  const tokens =
    /(?:[-.\d]+\s+){6}(?:cm|Tm|c)\b|(?:[-.\d]+\s+){2}[ml]\b|\/\w+\s+[\d.]+\s+Tf\b|<[\da-fA-F]+>\s*Tj\b|\b(?:q|Q|ET)\b/g
  const data = decode(stream)
  if (data.length > 8 * 1024 * 1024) return []
  for (const [token] of data.matchAll(tokens)) {
    if (symbols.length > 24000 || lines.length > 24000 || stack.length > 100) return []
    const args = token.split(/\s+/),
      op = args.pop()
    const [a, b, c, d, u, v] = args.map(Number)
    const [sx, sy, x, y] = matrix
    if (op === 'q') stack.push(matrix)
    if (op === 'Q') matrix = stack.pop() || matrix
    if (op === 'cm') {
      if (b || c) return []
      matrix = [a * sx, d * sy, x + sx * u, y + sy * v]
    }
    if (op === 'm') start = [x + sx * a, y + sy * b]
    if (op === 'c' && start) {
      if (Math.abs(start[1] - y - sy * v) < 0.1 && Math.abs(b - d) < 0.1 && x + sx * u > start[0])
        curves.push({ x: start[0], y: start[1], end: x + sx * u, bend: sy * (b - v) })
      start = null
    }
    if (op === 'l' && start) {
      if (Math.abs(start[0] - x - sx * a) < 0.01) lines.push([start[0], start[1], y + sy * b])
      start = null
    }
    if (op === 'Tf') {
      font = fonts.get(args[0].slice(1))
      size = b
    }
    if (op === 'Tm') {
      pos = [x + sx * u, y + sy * v]
      word = ''
    }
    if (op === 'Tj' && pos) {
      const code = font?.get(parseInt(args[0].slice(1), 16))
      if (word.length < 32) word += String.fromCharCode(code || 0)
      if (code >= 0xe050 && code <= 0xe264)
        symbols.push({ code, x: pos[0], y: pos[1], unit: (Math.abs(sy) * size) / 4 })
    }
    if (op === 'ET' && pos) {
      const mark = navigationText(word)
      if (mark) labels.push({ ...mark, text: word, x: pos[0], y: pos[1] })
      if (word === '3' && italic.has(font)) threes.push({ x: pos[0], y: pos[1] })
      if (/^(rit(ard(ando)?)?|rall(entando)?|accel(erando)?|a tempo|tempo primo)\.?$/i.test(word))
        words.push({ text: word, x: pos[0], y: pos[1] })
      pos = null
    }
  }
  const clefs = symbols.filter((s) => s.code === 0xe050 || s.code === 0xe062)
  if (clefs.length > 256) return []
  const systems = []
  // MuseScore draws a connecting line from just above the top staff
  // to the first line of the second staff at each barline.
  for (const first of clefs) {
    const unit = first.unit
    const upper = first.y + (first.code === 0xe050 ? 3 : 1) * unit
    const bars = lines
      .filter(([x, y, b]) => Math.abs(y - upper) < 0.1 * unit && upper - b > 7 * unit)
      .sort((a, b) => a[0] - b[0])
    if (bars.length < 2 || Math.abs(first.x - bars[0][0]) > 2 * unit) continue
    const lower = bars[0][2]
    if (!bars.every((l) => Math.abs(l[2] - lower) < unit * 0.1)) continue
    const staves = [upper, lower].map((top) =>
      clefs
        .filter((c) => Math.abs(top - c.y - (c.code === 0xe050 ? 3 : 1) * unit) < 0.12 * unit)
        .map((c) => ({ x: c.x, sign: c.code === 0xe050 ? 'G' : 'F' }))
        .sort((a, b) => a.x - b.x),
    )
    if (!staves.every((s) => s.length && Math.abs(s[0].x - first.x) < unit)) continue
    const bounds = bars.map((b) => b[0]).filter((x, i, a) => !i || x - a[i - 1] > unit)
    const heads = symbols.filter(
      (s) =>
        s.code >= 0xe0a2 && s.code <= 0xe0a4 && s.y < upper + 7 * unit && s.y > lower - 11 * unit,
    )
    const meters = [upper, lower].map((top) =>
      symbols
        .filter((s) => s.code >= 0xe080 && s.code <= 0xe08b && s.y < top && s.y > top - 4 * unit)
        .map((s) => ({ x: s.x, row: Math.round((top - s.y) / unit), digit: s.code - 0xe080 })),
    )
    const accidentals = symbols.filter(
      (s) => s.code >= 0xe260 && s.y < upper + 7 * unit && s.y > lower - 11 * unit,
    )
    const triplets = threes.filter((t) => t.y < upper + 5 * unit && t.y > lower - 9 * unit)
    const tempos = words.filter((t) => t.y < upper + 6 * unit && t.y > lower - 9 * unit)
    const arcs = curves.filter(
      (t) => t.y < upper + 8 * unit && t.y > lower - 10 * unit && Math.abs(t.bend) < 2 * unit,
    )
    const navigation = labels.filter((t) => t.y < upper + 8 * unit && t.y > lower - 10 * unit)
    systems.push({
      navigation,
      upper,
      lower,
      unit,
      bounds,
      staves,
      heads,
      meters,
      accidentals,
      triplets,
      tempos,
      arcs,
    })
  }
  return systems.sort((a, b) => b.upper - a.upper)
}
