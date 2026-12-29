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
function digits(font) {
  const stream = lookup(font, 'ToUnicode')
  const result = new Map()
  if (!(stream instanceof PDFRawStream)) return result
  const cmap = decode(stream)
  const add = (key, code) => {
    if (code >= 48 && code <= 57) result.set(key, code - 48)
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
        for (let n = 48; n <= 57; n++)
          if (n >= code && base + n - code <= parseInt(end, 16)) add(base + n - code, n)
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
    if (/(?:^|\+)FreeSerif$/.test(name)) fonts.set(key, digits(font))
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
