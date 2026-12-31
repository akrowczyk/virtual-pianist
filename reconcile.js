import { readNavigation } from './src/navigation.js'
// Use only on the MXL produced by Audiveris for the same local PDF.
import { DOMParser, XMLSerializer } from '@xmldom/xmldom'
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate'
const all = (el, tag) => Array.from(el.getElementsByTagName(tag))
const first = (el, tag) => el.getElementsByTagName(tag)[0]
const value = (el, tag) => first(el, tag)?.textContent
function add(parent, tag, text, before = null) {
  const node = parent.ownerDocument.createElement(tag)
  if (text != null) node.textContent = String(text)
  return parent.insertBefore(node, before)
}

function meterAt({ meters, unit, heads }, left, right) {
  const pair = meters.map((staff) => {
    const marks = staff
      .filter((s) => s.x >= left && s.x < Math.min(right, left + 18 * unit))
      .sort((a, b) => a.x - b.x)
    if (marks.length && heads.some((h) => h.x >= left && h.x < marks[0].x)) return
    if (marks.length === 1 && marks[0].row === 2) return { 10: '4/4', 11: '2/2' }[marks[0].digit]
    if (!marks.length || marks.some((s) => s.digit > 9) || marks.at(-1).x - marks[0].x > 2 * unit)
      return
    const number = (row) =>
      marks
        .filter((m) => m.row === row)
        .map((m) => m.digit)
        .join('')
    const label = number(1) + '/' + number(3)
    if (/^[1-9]\d?\/(1|2|4|8|16|32)$/.test(label)) return label
  })
  return pair[0] === pair[1] ? pair[0] : null
}

export function fixMeter(bar, label) {
  let attr = first(bar, 'attributes')
  if (attr && !(attr.compareDocumentPosition(first(bar, 'note')) & 4)) return false
  if (!attr) attr = add(bar, 'attributes', null, first(bar, 'note'))
  if (first(bar, 'time') !== first(attr, 'time') || all(attr, 'time').length > 1) return false
  const time = first(attr, 'time')
  if (time && (all(time, 'beats').length !== 1 || time.hasAttribute('number'))) return false
  const replacement = add(
    attr,
    'time',
    null,
    time || first(attr, 'staves') || first(attr, 'clef') || null,
  )
  if (time) attr.removeChild(time)
  const [n, d] = label.split('/')
  add(replacement, 'beats', n)
  add(replacement, 'beat-type', d)
  return true
}

const names = 'CDEFGAB'
const signs = { flat: -1, sharp: 1, natural: 0, 'double-sharp': 2, 'flat-flat': -2 }
// A down-stem chord with a second at the top can have two touching
// heads read as one. Recover the upper one only when the PDF contains
// both outlines and the lower, aligned heads confirm the column.
function checkChord(notes, system, left, scale, fifths) {
  if (notes.length < 3 || fifths == null) return 0
  const { unit, upper, heads, staves, accidentals } = system
  const root = notes[0],
    last = notes.at(-1)
  if (staves[0].length !== 1 || staves[0][0].sign !== 'G' || value(root, 'staff') !== '1') return 0
  const x = left + Number(root.getAttribute('default-x')) * scale
  if (
    notes.some(
      (n) =>
        value(n, 'stem') !== 'down' ||
        value(n, 'staff') !== '1' ||
        value(n, 'duration') !== value(root, 'duration') ||
        first(n, 'tie') ||
        first(n, 'grace') ||
        first(n, 'accidental') ||
        first(n, 'rest') ||
        first(n, 'cue'),
    )
  )
    return 0
  const steps = notes.map((n) => names.indexOf(value(n, 'step')) + 7 * Number(value(n, 'octave')))
  const extra = steps.at(-1) + 1
  if (extra !== steps[0] + 7 || steps.some((s, i) => i && s <= steps[i - 1])) return 0
  const aligned = heads.filter((h) => h.code === 0xe0a4 && Math.abs(h.x - x) < 0.55 * unit)
  const match = (h, step) => Math.abs(((h.y - upper) * 2) / unit + 38 - step) < 0.12
  const head = aligned.find((h) => match(h, extra))
  if (!head || !steps.slice(0, -1).every((s) => aligned.some((h) => match(h, s)))) return 0
  if (
    !heads.some(
      (h) =>
        h.code === head.code &&
        match(h, extra - 1) &&
        Math.abs((head.x - h.x) / unit - 1.18) < 0.12,
    )
  )
    return 0
  if (accidentals.some((a) => a.x >= left && a.x < head.x && Math.abs(a.y - head.y) < unit * 0.25))
    return 0
  const key = (fifths < 0 ? 'BEADGCF' : 'FCGDAEB').slice(0, Math.abs(fifths))
  if (
    Number(value(root, 'alter') || 0) !== (key.includes(names[extra % 7]) ? Math.sign(fifths) : 0)
  )
    return 0
  const bar = root.parentNode
  if (
    all(bar, 'note').some(
      (n) => value(n, 'staff') === '1' && value(n, 'voice') !== value(root, 'voice'),
    )
  )
    return 0
  if (first(last, 'notations') || first(last, 'lyric') || last.hasAttribute('id')) return 0
  const added = last.cloneNode(true)
  added.setAttribute('default-x', root.getAttribute('default-x'))
  const pitch = first(root, 'pitch').cloneNode(true)
  first(pitch, 'octave').textContent = String(Math.floor(extra / 7))
  added.replaceChild(pitch, first(added, 'pitch'))
  bar.insertBefore(added, last.nextSibling)
  return 1
}

function fixStaff(bar, index, system, left, right, state) {
  const { unit, staves, heads, upper, lower } = system
  const top = index ? lower : upper,
    clefs = staves[index]
  const accidental = new Map()
  const width = Number(bar.getAttribute('width'))
  let count = 0
  for (const node of Array.from(bar.childNodes)) {
    if (node.nodeName === 'attributes') {
      for (const c of all(node, 'clef')) {
        if (Number(c.getAttribute('number') || 1) !== index + 1) continue
        const sign = value(c, 'sign'),
          line = value(c, 'line')
        state.raw = state.output =
          !first(c, 'clef-octave-change') &&
          ((sign === 'G' && line === '2') || (sign === 'F' && line === '4'))
            ? sign
            : null
      }
      continue
    }
    if (
      node.nodeName !== 'note' ||
      Number(value(node, 'staff')) !== index + 1 ||
      !state.raw ||
      !width ||
      !node.hasAttribute('default-x')
    )
      continue
    const p = first(node, 'pitch')
    if (!p) continue
    const x = left + ((right - left) * Number(node.getAttribute('default-x'))) / width
    const sign = clefs.findLast((c) => c.x < x)?.sign
    if (!sign) continue
    const original = names.indexOf(value(p, 'step')) + 7 * Number(value(p, 'octave'))
    const explicit = value(node, 'accidental')
    const offset = sign === 'G' ? 38 : 26
    const matches = (step) =>
      heads.some(
        (h) =>
          Math.abs(h.x - x) < 0.92 * unit &&
          Math.abs(((h.y - top) * 2) / unit + offset - step) < 0.15,
      )
    let step = original
    // A switch between standard G and F clefs moves the same line by
    // exactly twelve diatonic steps. Never shift based on range alone.
    if (sign !== state.raw && clefs.length > 1 && state.fifths != null && !matches(original)) {
      const corrected = original + (sign === 'G' ? 12 : -12)
      if (
        corrected >= 0 &&
        corrected < 70 &&
        matches(corrected) &&
        (!explicit || Object.hasOwn(signs, explicit))
      ) {
        step = corrected
        const letter = names[step % 7]
        const fifths = state.fifths
        const key = (fifths < 0 ? 'BEADGCF' : 'FCGDAEB').slice(0, Math.abs(fifths))
        const alter =
          signs[explicit] ?? accidental.get(step) ?? (key.includes(letter) ? Math.sign(fifths) : 0)
        first(p, 'step').textContent = letter
        first(p, 'octave').textContent = String(Math.floor(step / 7))
        if (first(p, 'alter')) p.removeChild(first(p, 'alter'))
        if (alter) add(p, 'alter', alter, first(p, 'octave'))
        count++
      }
    }
    if (Object.hasOwn(signs, explicit)) accidental.set(step, signs[explicit])
    if (
      state.output !== sign &&
      !first(node, 'chord') &&
      matches(step) &&
      (step !== original || state.output !== state.raw)
    ) {
      const attr = add(bar, 'attributes', null, node)
      const clef = add(attr, 'clef')
      clef.setAttribute('number', String(index + 1))
      add(clef, 'sign', sign)
      add(clef, 'line', sign === 'G' ? 2 : 4)
      state.output = sign
    }
  }
  return count
}

// An omitted triplet mark can make a beamed run spill into a phantom
// second voice. Require the printed italic 3, an adjacent triplet and
// an overlap of exactly the excess duration before shortening anything.
function checkTuplet(bar, system, left, right) {
  const { unit, triplets } = system
  if (!triplets.some((t) => t.x > left && t.x < right)) return 0
  const items = Array.from(bar.childNodes).filter((n) =>
    ['note', 'forward', 'backup'].includes(n.nodeName),
  )
  const end = items.findIndex((n) => n.nodeName === 'backup')
  const next = items[end + 1],
    continuation = items[end + 2]
  if (end < 5 || next?.nodeName !== 'forward' || continuation?.nodeName !== 'note') return 0
  const duration = (n) => Number(value(n, 'duration'))
  const excess = duration(items[end]) - duration(next)
  if (excess <= 0 || value(continuation, 'actual-notes') !== '3') return 0
  const staff = value(continuation, 'staff')
  const start = items.findLastIndex(
    (n, i) => i < end && value(n, 'beam') === 'begin' && !first(n, 'chord'),
  )
  if (start < 0) return 0
  const run = items.slice(start, end)
  if (run.some((n) => n.nodeName !== 'note' || value(n, 'staff') !== staff || !first(n, 'stem')))
    return 0
  const split = run.findIndex((n) => first(n, 'time-modification'))
  if (
    split < 2 ||
    !run
      .slice(split)
      .every((n) => value(n, 'actual-notes') === '3' && value(n, 'normal-notes') === '2')
  )
    return 0
  const missing = run.slice(0, split)
  const beats = missing.filter((n) => !first(n, 'chord'))
  if (beats.length < 2 || missing.some((n) => duration(n) % 3 || first(n, 'tuplet'))) return 0
  if (beats.reduce((a, n) => a + duration(n), 0) !== excess * 3) return 0
  if (
    items
      .slice(0, end)
      .filter((n) => !first(n, 'chord'))
      .reduce((a, n) => a + duration(n), 0) !== duration(items[end])
  )
    return 0
  const x = (n) =>
    left +
    ((right - left) * Number(n.getAttribute('default-x'))) / Number(bar.getAttribute('width'))
  const top = staff === '1' ? system.upper : system.lower
  const marked = triplets.filter((t) => Math.abs(top - 2 * unit - t.y) < 6 * unit)
  if (
    !marked.some((t) => t.x > x(beats[0]) && t.x < x(run[split])) ||
    !marked.some((t) => t.x > x(run[split]) && t.x < x(continuation))
  )
    return 0
  for (const n of missing) {
    first(n, 'duration').textContent = String((duration(n) * 2) / 3)
    n.insertBefore(first(run[split], 'time-modification').cloneNode(true), first(n, 'stem'))
  }
  for (const [note, type] of [
    [beats[0], 'start'],
    [beats.at(-1), 'stop'],
  ]) {
    const notation = first(note, 'notations') || add(note, 'notations')
    add(notation, 'tuplet').setAttribute('type', type)
  }
  first(items[end], 'duration').textContent = String(duration(next))
  return 1
}

// A page or system break splits a tie into two separate arcs. Only
// complete a missing upper tie if the same two-note chord recurs, its
// lower note is already tied and both halves of the upper arc are visible.
function joinSystems(a, b) {
  if (!a || !b) return 0
  function chord({ bar, system, left, right }, end) {
    if (system.staves[0].length !== 1 || system.staves[0][0].sign !== 'G') return
    const notes = all(bar, 'note').filter((n) => value(n, 'staff') === '1')
    const pair = end ? notes.slice(-2) : notes.slice(0, 2)
    if (
      pair.length !== 2 ||
      first(pair[0], 'chord') ||
      !first(pair[1], 'chord') ||
      (!end && notes[2] && first(notes[2], 'chord'))
    )
      return
    if (
      first(pair[0], 'tie')?.getAttribute('type') !== (end ? 'start' : 'stop') ||
      first(pair[1], 'tie') ||
      first(pair[1], 'tied')
    )
      return
    const { unit, upper, arcs } = system
    const x =
      left +
      ((right - left) * Number(pair[1].getAttribute('default-x'))) /
        Number(bar.getAttribute('width'))
    const step = names.indexOf(value(pair[1], 'step')) + 7 * Number(value(pair[1], 'octave'))
    const y = upper + ((step - 38) * unit) / 2
    if (
      !arcs.some(
        (t) =>
          t.bend > 0 &&
          Math.abs(t.y - y - 0.4 * unit) < 0.15 * unit &&
          (end
            ? Math.abs(t.end - right) < 0.2 * unit && Math.abs(t.x - x - 1.45 * unit) < 0.55 * unit
            : Math.abs(t.end - x) < 0.6 * unit),
      )
    )
      return
    return pair
  }
  const from = chord(a, true),
    to = chord(b, false)
  if (
    !from ||
    !to ||
    from.some((n, i) =>
      ['step', 'alter', 'octave', 'voice'].some((k) => value(n, k) !== value(to[i], k)),
    )
  )
    return 0
  for (const [n, type] of [
    [from[1], 'start'],
    [to[1], 'stop'],
  ]) {
    add(n, 'tie', null, first(n, 'duration').nextSibling).setAttribute('type', type)
    add(first(n, 'notations') || add(n, 'notations'), 'tied').setAttribute('type', type)
  }
  return 1
}

// Insert only legible directions on a matched grand staff. Targets
// sit at the left edge of a bar, while jumps are normally right-aligned.
function printedNavigation(bar, system, left, right) {
  if (!system.navigation?.length || !first(bar, 'note')) return 0
  const seen = { nav: {}, copies: [] }
  for (const node of Array.from(bar.childNodes)) {
    if (['direction', 'sound', 'barline'].includes(node.nodeName)) readNavigation(node, seen, 0)
  }
  let count = 0
  for (const mark of system.navigation) {
    const { kind, x, y, text } = mark
    const target = kind === 'coda' || kind === 'segno'
    const staff = Math.abs(y - system.upper) < Math.abs(y - system.lower) ? 1 : 2
    const u = system.unit
    if (kind === 'simile') {
      if (
        x < left ||
        x >= right ||
        Math.abs(y - (staff === 1 ? system.upper : system.lower) + 2 * u) > 2 * u ||
        first(bar, 'measure-repeat') ||
        seen.copies.some((c) => !c.staff || c.staff === staff)
      )
        continue
    } else {
      const boundary = target ? x + 1.35 * u : x - 0.25 * u
      if (boundary < left || boundary >= right) continue
      if (seen.nav[kind] && (!mark.until || seen.nav[kind].until)) continue
      if (kind === 'coda' && seen.nav.tocoda) continue
    }
    const dir = add(bar, 'direction', null, first(bar, 'note'))
    const type = add(dir, 'direction-type')
    if (target) add(type, kind)
    else
      add(
        type,
        'words',
        kind === 'simile'
          ? '%'
          : kind === 'ds' && !mark.until
            ? 'D.S.'
            : kind === 'dc' && !mark.until
              ? 'D.C.'
              : text,
      )
    add(dir, 'staff', staff)
    readNavigation(dir, seen, 0)
    count++
  }
  return count
}

function printedTempo(bar, system, left, right) {
  if (
    !system.tempos.length ||
    first(bar, 'metronome') ||
    all(bar, 'sound').some((s) => s.hasAttribute('tempo')) ||
    first(bar, 'words')
  )
    return 0
  const marks = system.tempos.filter((t) => t.x >= left && t.x < right)
  if (marks.length !== 1) return 0
  const mark = marks[0]
  const notes = all(bar, 'note').filter(
    (n) => !first(n, 'chord') && !first(n, 'grace') && n.hasAttribute('default-x'),
  )
  const distance = (n) =>
    Math.abs(
      left +
        ((right - left) * Number(n.getAttribute('default-x'))) / Number(bar.getAttribute('width')) -
        mark.x,
    )
  const nearest = notes.sort((a, b) => distance(a) - distance(b))[0]
  if (!nearest || distance(nearest) > system.unit) return 0
  const dir = add(bar, 'direction', null, nearest)
  add(add(dir, 'direction-type'), 'words', mark.text)
  add(dir, 'staff', value(nearest, 'staff'))
  return 1
}

export function reconcile(bytes, pages, progress = () => {}) {
  if (!pages?.length || pages.some((p) => !p.length)) return bytes
  const files = unzipSync(bytes)
  const file = Object.keys(files).find((f) => /^[^/]+\.xml$/i.test(f))
  if (!file) return bytes
  const doc = new DOMParser().parseFromString(strFromU8(files[file]), 'application/xml')
  if (all(doc, 'part').length !== 1 || value(doc, 'staves') !== '2') return bytes
  const rows = []
  for (const bar of all(doc, 'measure')) {
    const print = first(bar, 'print')
    if (
      !rows.length ||
      print?.getAttribute('new-system') === 'yes' ||
      print?.getAttribute('new-page') === 'yes'
    )
      rows.push([])
    rows.at(-1).push(bar)
  }
  const systems = pages.flat()
  if (systems.length !== rows.length) return bytes
  const states = [{}, {}]
  let previous
  let changes = 0,
    meter
  for (const [r, row] of rows.entries()) {
    const system = systems[r],
      { bounds } = system
    const aligned =
      bounds.length === row.length + 1 &&
      row.every((bar, i) => {
        const scale = (bounds[i + 1] - bounds[i]) / system.unit / Number(bar.getAttribute('width'))
        return Math.abs(scale - 0.1) < 0.009
      })
    for (const [i, bar] of row.entries()) {
      const left = bounds[i],
        right = bounds[i + 1]
      const time = first(bar, 'time')
      if (time) meter = value(time, 'beats') + '/' + value(time, 'beat-type')
      const label = aligned && all(bar, 'time').length <= 1 && meterAt(system, left, right)
      if (label && meter !== label && first(bar, 'note') && fixMeter(bar, label)) {
        meter = label
        changes++
      }
      for (const [index, state] of states.entries()) {
        const fifths = value(bar, 'fifths')
        if (fifths != null) state.fifths = Number(fifths)
        if (aligned) changes += fixStaff(bar, index, system, left, right, state)
        else state.raw = state.output = null
      }
      if (aligned) {
        changes += checkTuplet(bar, system, left, right)
        changes += printedTempo(bar, system, left, right)
        changes += printedNavigation(bar, system, left, right)
        const part = { bar, system, left, right }
        if (!i) changes += joinSystems(previous, part)
        previous = part
      } else previous = null
      if (aligned && states[0].raw === 'G') {
        const chords = []
        for (const n of all(bar, 'note')) {
          if (!first(n, 'chord')) chords.push([n])
          else chords.at(-1)?.push(n)
        }
        const scale = (right - left) / Number(bar.getAttribute('width'))
        for (const chord of chords)
          changes += checkChord(chord, system, left, scale, states[0].fifths)
      }
    }
  }
  if (!changes) return bytes
  progress('Checked printed notes, clefs, meter and navigation · ' + changes + ' corrections')
  files[file] = strToU8(new XMLSerializer().serializeToString(doc))
  return Buffer.from(zipSync(files))
}
