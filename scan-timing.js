// Second pass for raster scores. Only consume the local recognizer's own
// temporary project and its corresponding exports, never imported MusicXML.
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate'
import { fixMeter } from './reconcile.js'

const all = (el, tag) => Array.from(el.getElementsByTagName(tag))
const one = (el, tag) => el.getElementsByTagName(tag)[0]
const val = (el, tag) => one(el, tag)?.textContent
const attr = (el, k) => el?.getAttribute(k)
const x = (n) => Number(attr(n, 'default-x'))
const dur = (n) => Number(val(n, 'duration'))
const staff = (n) => Number(val(n, 'staff'))
const isStart = (m) => ['new-page', 'new-system'].some((a) => attr(one(m, 'print'), a) === 'yes')

function unpack(bytes) {
  const files = unzipSync(bytes)
  const path = Object.keys(files).find((k) => /^[^/]+\.xml$/i.test(k))
  if (!path) return
  const doc = new DOMParser().parseFromString(strFromU8(files[path]), 'application/xml')
  if (all(doc, 'part').length !== 1 || val(doc, 'staves') !== '2' || !one(doc, 'measure')) return
  const pages = all(doc, 'miscellaneous-field').filter((n) =>
    /^source-sheet-\d+$/.test(attr(n, 'name')),
  )
  return {
    doc,
    pages,
    bytes,
    bars: all(doc, 'measure'),
    save() {
      files[path] = strToU8(new XMLSerializer().serializeToString(doc))
      return Buffer.from(zipSync(files))
    },
  }
}

// Only rejoin a split inside one page, with consecutive system IDs and
// independent printed bar numbers confirming the continuing count.
function continuous(a, b) {
  const end = a.pages.at(-1),
    start = b.pages[0]
  if (
    !end ||
    !start ||
    attr(end, 'name') !== attr(start, 'name') ||
    Number(end.textContent.trim().split(/\s+/).at(-1)) + 1 !== parseInt(start.textContent) ||
    one(a.bars.at(-1), 'barline') ||
    one(b.bars[0], 'barline') ||
    attr(one(a.doc, 'part'), 'id') !== attr(one(b.doc, 'part'), 'id')
  )
    return false
  const numbers = new Set(
    all(b.doc, 'credit-words')
      .filter(
        (n) =>
          Number(attr(n, 'font-size')) <= 11 &&
          Number(attr(n, 'default-x')) < Number(val(b.doc, 'page-width')) * 0.25,
      )
      .map((n) => Number(n.textContent.replace(/\s/g, ''))),
  )
  return b.bars.filter((m, i) => isStart(m) && numbers.has(a.bars.length + i + 1)).length >= 2
}
function join(a, b) {
  const { doc, bars } = a
  const first = b.bars[0]
  const part = one(doc, 'part')
  one(first, 'print')?.setAttribute('new-system', 'yes')
  for (const m of b.bars) {
    const copy = doc.importNode(m, true)
    copy.setAttribute('number', String(bars.length + 1))
    part.appendChild(copy)
    bars.push(copy)
  }
  a.pages.at(-1).textContent += ' ' + b.pages[0].textContent
  for (const field of b.pages.slice(1)) {
    const copy = doc.importNode(field, true)
    one(doc, 'miscellaneous').appendChild(copy)
    a.pages.push(copy)
  }
  a.changed = true
}

// The internal sheet keeps head positions even when rhythm assignment
// discarded the last beat. Read just the system geometry, not glyph bitmaps.
function geometry(project) {
  const systems = new Map()
  if (!project) return systems
  let budget = 96 * 1024 * 1024
  const sheets = unzipSync(project, {
    filter: (f) => /^sheet#\d+\/sheet#\d+\.xml$/.test(f.name) && (budget -= f.originalSize) >= 0,
  })
  for (const [path, data] of Object.entries(sheets)) {
    const page = path.match(/#(\d+)/)[1]
    for (const [source] of strFromU8(data).matchAll(/<system [^>]*>[\s\S]*?<\/system>/g)) {
      const ids = Array.from(source.matchAll(/<staff [^>]*\bid="(\d+)"/g), (m) => m[1])
      if (ids.length !== 2) continue
      const heads = Array.from(source.matchAll(/<head [^>]*>\s*<bounds [^>]*\/>/g), ([tag]) => {
        const get = (k) => tag.match(new RegExp(' ' + k + '="([^"]+)"'))?.[1]
        return {
          x: Number(get('x')),
          staff: ids.indexOf(get('staff')) + 1,
          pitch: Number(get('pitch')),
          shape: get('shape'),
          grade: Number(get('grade')),
        }
      })
      const bars = []
      for (const [tag] of source.matchAll(/<stack [^>]*>/g)) {
        if (tag.includes('special="CAUTIONARY"')) continue
        const l = Number(tag.match(/left="(\d+)"/)?.[1]),
          r = Number(tag.match(/right="(\d+)"/)?.[1])
        bars.push(
          heads
            .filter((h) => h.staff && h.x >= l && h.x < r)
            .map((h) => ({ ...h, x: h.x - l, width: r - l })),
        )
      }
      systems.set(page + '.' + source.match(/<system [^>]*\bid="(\d+)"/)?.[1], bars)
    }
  }
  return systems
}

function align(score, systems) {
  const rows = []
  for (const m of score.bars) {
    if (!rows.length || isStart(m)) rows.push([])
    rows.at(-1).push(m)
  }
  const keys = score.pages.flatMap((p) =>
    p.textContent
      .trim()
      .split(/\s+/)
      .map((id) => attr(p, 'name').split('-').at(-1) + '.' + id),
  )
  const result = new Map()
  if (rows.length === keys.length)
    rows.forEach((row, i) => {
      const geometry = systems.get(keys[i])
      if (geometry?.length === row.length) row.forEach((m, j) => result.set(m, geometry[j]))
    })
  return result
}

function inspect(bar, state, heads) {
  state.div = Number(val(bar, 'divisions')) || state.div
  const div = state.div
  const time = one(bar, 'time')
  if (time) state.meter = val(time, 'beats') + '/' + val(time, 'beat-type')
  const [n, d] = (state.meter || '').split('/').map(Number)
  if (one(bar, 'fifths')) state.key = val(bar, 'fifths')
  for (const c of all(bar, 'clef')) state.clefs[attr(c, 'number')] = val(c, 'sign') + val(c, 'line')
  const notes = all(bar, 'note')
  const lines = [1, 2].map((s) => notes.filter((n) => staff(n) === s))
  const simple = lines.every(
    (l) =>
      l.length &&
      l.every(
        (n) =>
          n.hasAttribute('default-x') &&
          !one(n, 'chord') &&
          !one(n, 'grace') &&
          !one(n, 'time-modification') &&
          val(n, 'voice') === val(l[0], 'voice'),
      ),
  )
  return {
    bar,
    div,
    beats: (n * 4) / d,
    meter: state.meter,
    heads,
    lines,
    simple,
    context: [div, state.key, state.clefs[1], state.clefs[2]].join(':'),
  }
}
const sum = (notes) => notes.reduce((s, n) => s + dur(n), 0)
const close = (a, b) => a.length === b.length && a.every((v, i) => Math.abs(v - b[i]) < 0.014)

// Require every filled head on BOTH staves, including the lost tail, to
// match another complete run in this scan. Reject accidentals, ambiguous
// chords, changes of key/clef, and any variation in relative spacing.
function pattern(m) {
  if (
    !m.heads ||
    m.heads.length > 256 ||
    !m.context.endsWith(':G2:F4') ||
    [
      'accidental',
      'direction',
      'tie',
      'grace',
      'barline',
      'clef',
      'notations',
      'time-modification',
    ].some((k) => one(m.bar, k))
  )
    return
  const heads = m.heads
    .filter((h) => h.shape === 'NOTEHEAD_BLACK')
    .sort((a, b) => a.staff - b.staff || a.x - b.x)
    .filter(
      (h, i, a) =>
        !i || a[i - 1].staff !== h.staff || a[i - 1].x !== h.x || a[i - 1].pitch !== h.pitch,
    )
  if (
    heads.length < 12 ||
    !heads.some((h) => h.staff === 1) ||
    heads.filter((h) => h.staff === 2).length < 4 ||
    heads.some((h, i) => i && h.staff === heads[i - 1].staff && h.x - heads[i - 1].x < 8)
  )
    return
  if (!Number(attr(m.bar, 'width'))) return
  const start = Math.min(...heads.map((h) => h.x)),
    end = Math.max(...heads.map((h) => h.x))
  if (m.heads.some((h) => h.shape !== 'NOTEHEAD_BLACK' && (h.x >= start || h.grade >= 0.55))) return
  return {
    key: m.context + '|' + heads.map((h) => h.staff + ':' + h.pitch).join(','),
    grid: heads.map((h) => (h.x - start) / (end - start)),
    heads,
  }
}
function recoverRuns(bars, report) {
  const templates = new Map()
  for (const m of bars) {
    const p = (m.pattern = pattern(m))
    if (
      !p ||
      !m.simple ||
      !one(m.bar, 'time') ||
      all(m.bar, 'backup').length !== 1 ||
      one(m.bar, 'forward') ||
      !m.lines.every((l) => sum(l) === m.div * m.beats)
    )
      continue
    const notes = m.lines.flat().filter((n) => one(n, 'pitch'))
    if (
      notes.length !== p.heads.length ||
      notes.some((n, i) => staff(n) !== p.heads[i].staff || !one(n, 'beam'))
    )
      continue
    const timing = m.lines.map((l) => l.map((n) => dur(n)).join(',')).join('|')
    const old = templates.get(p.key)
    if (old === undefined) templates.set(p.key, { m, timing })
    else if (old && old.timing !== timing) templates.set(p.key, null)
  }
  for (const [i, m] of bars.entries()) {
    const p = m.pattern,
      ref = templates.get(p?.key)?.m
    if (
      !ref ||
      attr(m.bar, 'implicit') === 'yes' ||
      all(ref.bar, 'time').length !== 1 ||
      dur(one(ref.bar, 'backup')) !== ref.beats * ref.div ||
      !close(p.grid, ref.pattern.grid) ||
      !(ref.beats > m.beats) ||
      !bars[i + 1] ||
      !one(bars[i + 1].bar, 'time') ||
      one(m.bar, 'time')
    )
      continue
    const start = Math.min(...p.heads.map((h) => h.x))
    const scale = Math.max(...p.heads.map((h) => h.x)) - start
    const left = Math.min(...ref.lines.flat().map(x)),
      width = Math.max(...ref.lines.flat().map(x)) - left
    const at = (n) =>
      Math.round(
        ((start + (scale * (x(n) - left)) / width) * Number(attr(m.bar, 'width'))) /
          p.heads[0].width,
      )
    if (
      !width ||
      ref.lines
        .flat()
        .filter((n) => one(n, 'pitch'))
        .some((n, j) => {
          const h = p.heads[j]
          const step = Number(val(n, 'octave')) * 7 + 'CDEFGAB'.indexOf(val(n, 'step'))
          return (
            (h.staff === 1 ? 34 : 22) - step !== h.pitch ||
            Math.abs(at(n) - (h.x * Number(attr(m.bar, 'width'))) / h.width) > 3
          )
        })
    )
      continue
    if (
      !m.lines.every((line, s) => {
        const prefix = line.filter(
          (n) => one(n, 'beam') && ['eighth', '16th', '32nd'].includes(val(n, 'type')),
        )
        const full = ref.lines[s].filter((n) => one(n, 'pitch'))
        return (
          prefix.length >= 4 &&
          prefix.length < full.length &&
          prefix.every((n, j) =>
            ['step', 'alter', 'octave', 'duration'].every((k) => val(n, k) === val(full[j], k)),
          )
        )
      })
    )
      continue
    if (!fixMeter(m.bar, ref.meter)) continue
    for (const n of Array.from(m.bar.children))
      if (['note', 'backup', 'forward'].includes(n.localName)) m.bar.removeChild(n)
    for (const n of ref.bar.children)
      if (['note', 'backup'].includes(n.localName)) {
        const copy = m.bar.ownerDocument.importNode(n, true)
        if (n.localName === 'note') copy.setAttribute('default-x', String(at(n)))
        m.bar.appendChild(copy)
      }
    report(
      m,
      'Recovered a truncated ' + ref.meter + ' run using matching noteheads on both staves.',
    )
  }
}

// Stacked digits occasionally become identical towers of hollow heads.
// Insist on low recognition grades, all four staff spaces, and two
// independent, complete short voices before removing any apparent chord.
function stackedMeter(m, next) {
  const { bar, heads, lines, div } = m
  if (
    !heads ||
    !next ||
    !one(next.bar, 'time') ||
    one(bar, 'time') ||
    one(bar, 'forward') ||
    all(bar, 'backup').length !== 1
  )
    return
  const ghosts = heads.filter((h) => h.shape === 'NOTEHEAD_VOID')
  if (ghosts.length !== 8 || !ghosts.every((h) => h.grade < 0.5 && Math.abs(h.x - ghosts[0].x) < 6))
    return
  if (
    !lines.every(
      (line, i) =>
        ghosts
          .filter((h) => h.staff === i + 1)
          .map((h) => h.pitch)
          .sort((a, b) => a - b)
          .join() === '-3,-1,1,3' &&
        line.length > 4 &&
        line
          .slice(0, 4)
          .every((n, j) => dur(n) === 2 * div && x(n) < 24 && !!one(n, 'chord') === !!j) &&
        line.slice(4).every((n) => !one(n, 'chord') && !one(n, 'time-modification')) &&
        sum(line.slice(4)) === 1.5 * div,
    )
  )
    return
  if (
    !lines.some(
      (l) =>
        l.length === 10 &&
        l.slice(4).every((n) => dur(n) === div / 4 && all(n, 'beam').length === 2),
    ) ||
    !lines.some((l) => l.length === 5 && one(l[4], 'dot')) ||
    dur(one(bar, 'backup')) !== 3.5 * div ||
    !fixMeter(bar, '3/8')
  )
    return
  for (const line of lines) for (const n of line.slice(0, 4)) bar.removeChild(n)
  one(one(bar, 'backup'), 'duration').textContent = String(1.5 * div)
  return true
}

// Audiveris can split a single beamed line into voices when one hook
// disappears. A complete opposite staff supplies independent beat anchors.
// Change a duration only if a unique fix aligns every shared column.
function alignBeams({ bar, lines, beats, div }) {
  const [upper, lower] = lines
  const end = beats * div,
    unit = div / 4
  if (
    !Number.isInteger(unit) ||
    !one(bar, 'backup') ||
    upper.length > 128 ||
    lower.length > 128 ||
    sum(upper) !== end ||
    upper.length < 5 ||
    lower.length < 5 ||
    [...upper, ...lower].some(
      (n) =>
        one(n, 'chord') ||
        one(n, 'grace') ||
        one(n, 'time-modification') ||
        !n.hasAttribute('default-x'),
    ) ||
    !lines.every((l) => l.every((n, i) => !i || x(n) > x(l[i - 1]))) ||
    dur(one(bar, 'backup')) !== end ||
    one(bar, 'direction') ||
    all(bar, 'time').length > 1 ||
    (one(bar, 'time') && !(one(bar, 'time').compareDocumentPosition(one(bar, 'note')) & 4))
  )
    return false
  const chunks = [[]]
  let start = 0
  for (const node of bar.children) {
    if (node.localName === 'note' && staff(node) === 2) chunks.at(-1).push(node)
    if (node.localName === 'forward') chunks.push([])
  }
  const backups = all(bar, 'backup'),
    forwards = all(bar, 'forward')
  // A backup resets the cursor before each lower voice. Do not apply
  // this model to interleaved voices or cross-staff writing.
  const events = Array.from(bar.children).filter((n) =>
    ['note', 'backup', 'forward'].includes(n.localName),
  )
  const expected = [...upper, backups[0], ...chunks[0]]
  if (chunks.length === 2) expected.push(backups[1], forwards[0], ...chunks[1])
  if (
    events.length !== expected.length ||
    events.some((n, i) => n !== expected[i]) ||
    backups.length !== chunks.length ||
    chunks.length > 2 ||
    chunks.some((l) => !l.length) ||
    forwards.some((f) => !dur(f))
  )
    return false
  const anchors = upper.map((n, i) => [x(n), sum(upper.slice(0, i))])
  const fixes = []
  for (const [i, line] of chunks.entries()) {
    const target = forwards[i] ? dur(forwards[i]) : end
    const excess = start + sum(line) - target
    if (forwards[i] && dur(backups[i + 1]) !== start + sum(line)) return false
    if (excess === unit) {
      const candidates = line.filter((n, j) => {
        if (
          dur(n) !== unit * 2 ||
          val(n, 'type') !== 'eighth' ||
          !one(n, 'beam') ||
          !j ||
          one(n, 'tie') ||
          one(n, 'dot')
        )
          return false
        const col = x(n)
        const anchor = anchors.find(([a]) => Math.abs(a - col) < 3)
        const spacing = ((col - x(line[j - 1])) * unit) / dur(line[j - 1])
        const next = line[j + 1] ? x(line[j + 1]) : Number(attr(bar, 'width'))
        if (
          !anchor ||
          spacing < 10 ||
          Math.abs(next - col - spacing) > spacing * 0.27 ||
          (!line[j + 1] && val(n, 'beam') !== 'end')
        )
          return false
        let matched = 0,
          t = start
        for (const note of line) {
          const pair = anchors.find(([a]) => Math.abs(a - x(note)) < 3)
          if (pair && pair[1] !== t) return false
          if (pair) matched++
          t += note === n ? unit : dur(note)
        }
        return (
          matched >= 4 ||
          (chunks.length === 2 &&
            matched >= 2 &&
            line.length >= 6 &&
            line.every(
              (note, k) =>
                k === 0 ||
                Math.abs(x(note) - x(line[k - 1]) - (spacing * dur(line[k - 1])) / unit) <
                  spacing * 0.3 ||
                line[k - 1] === n,
            ))
        )
      })
      if (candidates.length !== 1) return false
      fixes.push([candidates[0], forwards[i] && backups[i + 1], target])
    } else if (excess !== 0) return false
    start = target
  }
  for (const [n, backup, target] of fixes) {
    one(n, 'duration').textContent = String(unit)
    one(n, 'type').textContent = '16th'
    const hook = one(n, 'beam').cloneNode(false)
    hook.setAttribute('number', '2')
    hook.textContent = val(n, 'beam') === 'end' ? 'backward hook' : 'forward hook'
    n.insertBefore(hook, one(n, 'beam').nextSibling)
    if (backup) one(backup, 'duration').textContent = String(target)
  }
  return fixes.length > 0
}

// A false rest inside a continuous beam can push just one hand past
// the bar line. Require equally spaced attacks across the entire line.
function extraRest({ simple, bar, lines, beats, div }) {
  if (
    !simple ||
    all(bar, 'backup').length !== 1 ||
    one(bar, 'forward') ||
    one(bar, 'time') ||
    sum(lines[0]) !== beats * div ||
    dur(one(bar, 'backup')) !== beats * div
  )
    return false
  const rests = lines[1].filter((n) => one(n, 'rest'))
  if (rests.length !== 1) return false
  const rest = rests[0],
    j = lines[1].indexOf(rest),
    line = lines[1].filter((n) => n !== rest)
  if (
    !j ||
    j === line.length ||
    line.length < 6 ||
    sum(line) !== beats * div ||
    !line.every((n) => dur(n) === div / 2 && one(n, 'beam'))
  )
    return false
  const step = (x(line.at(-1)) - x(line[0])) / (line.length - 1)
  if (
    step < 15 ||
    !line.every((n, k) => Math.abs(x(n) - x(line[0]) - step * k) < step * 0.1) ||
    val(line[j - 1], 'beam') !== 'continue' ||
    val(line[j], 'beam') !== 'end' ||
    x(rest) >= x(line[j]) ||
    x(rest) <= x(line[j]) - step * 0.4
  )
    return false
  bar.removeChild(rest)
  return true
}

function check(score, systems, progress) {
  const positions = align(score, systems)
  const state = { clefs: {} }
  const bars = score.bars.map((b) => inspect(b, state, positions.get(b)))
  const issues = new Map()
  const report = (m, msg) => issues.set(m.bar, 'Bar ' + attr(m.bar, 'number') + ' — ' + msg)
  recoverRuns(bars, report)
  for (const [i, m] of bars.entries()) {
    const { bar, lines, heads, beats, div } = m
    if (
      issues.has(bar) ||
      !beats ||
      !div ||
      attr(bar, 'implicit') === 'yes' ||
      all(bar, 'time').length > 1 ||
      attr(one(bar, 'time'), 'number') ||
      one(bar, 'barline')
    )
      continue
    if (stackedMeter(m, bars[i + 1]))
      report(m, 'Read stacked symbols as 3/8. Check the short bar and following clef.')
    else if (extraRest(m))
      report(m, 'Removed a rest inside a continuous beam. Check the next accidental.')
    else if (alignBeams(m)) report(m, 'Adjusted beamed notes to align with the other staff.')
    else if (
      m.simple &&
      i > 0 &&
      bars[i + 1]?.meter === m.meter &&
      one(bars[i + 1].bar, 'time') &&
      !one(bar, 'time') &&
      !one(bar, 'forward') &&
      all(bar, 'backup').length === 1 &&
      lines.every(
        (l) => l.length >= 4 && sum(l) === div * (beats - 1) && l.every((n) => one(n, 'pitch')),
      ) &&
      dur(one(bar, 'backup')) === div * (beats - 1)
    ) {
      bar.setAttribute('implicit', 'yes')
      report(m, 'Both staves end one beat early before a meter change. Kept the shorter bar.')
    } else if (heads) {
      const lost =
        heads.filter((h) => h.shape === 'NOTEHEAD_BLACK').length - all(bar, 'pitch').length
      if (lost >= 3)
        report(
          m,
          'The scan found more noteheads than it could place. Check for missing notes or a meter change.',
        )
    }
  }
  if (!issues.size && !score.changed) return score.bytes
  if (issues.size) {
    const meta = one(score.doc, 'miscellaneous')
    for (const bar of score.bars) {
      const message = issues.get(bar)
      if (!message) continue
      const field = score.doc.createElement('miscellaneous-field')
      field.setAttribute('name', 'piano-scan-review')
      field.textContent = message
      meta.appendChild(field)
    }
    progress('Checked timing in ' + issues.size + ' flagged bars')
  }
  return score.save()
}
export function checkScanTiming(files, project, progress = () => {}) {
  const scores = files.map(unpack)
  if (scores.some((s) => !s || !s.pages.length)) return files
  const groups = []
  for (const s of scores) {
    const prev = groups.at(-1)
    if (prev && continuous(prev, s)) {
      join(prev, s)
      progress('Rejoined consecutive systems on the same page')
    } else groups.push(s)
  }
  const systems = geometry(project)
  return groups.map((s) => check(s, systems, progress))
}
