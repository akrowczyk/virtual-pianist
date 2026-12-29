import { applyExpression, dynamicMark, velocity } from './expression.js'
import { performanceTempos } from './tempo.js'

// MusicXML timing is a cursor shared by the voices of one part. Resolve
// backups and forwards within each bar before joining the parts together.
export class ImportError extends Error {}
const all = (node, name) => Array.from(node?.getElementsByTagNameNS('*', name) ?? [])
const first = (node, name) => node?.getElementsByTagNameNS('*', name)[0]
const text = (node, name) => first(node, name)?.textContent.trim() || ''
const attr = (node, name) => node?.getAttribute(name)
const duration = {
  maxima: 32,
  long: 16,
  breve: 8,
  whole: 4,
  half: 2,
  quarter: 1,
  eighth: 0.5,
  '16th': 0.25,
  '32nd': 0.125,
  '64th': 0.0625,
  '128th': 0.03125,
}
const pitch = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }

function partsOf(root) {
  if (root.localName === 'score-partwise')
    return all(root, 'part').map((part) => all(part, 'measure'))
  if (root.localName === 'score-timewise') {
    const parts = new Map()
    all(root, 'measure').forEach((bar, i) => {
      for (const p of all(bar, 'part')) {
        const id = attr(p, 'id')
        if (!parts.has(id)) parts.set(id, [])
        parts.get(id)[i] = p
      }
    })
    return [...parts.values()]
  }
  throw new ImportError('This XML file is not a MusicXML partwise or timewise score.')
}

// Form a finite playback order for simple and nested barline repeats,
// including numbered endings. Do not follow arbitrary text directions.
function orderOf(bars) {
  const result = [],
    stack = []
  let pass = 1,
    ending = null
  for (let i = 0, steps = 0; i < bars.length; ) {
    if (++steps > 30000) throw new ImportError('Too many measures or repeats to play this score.')
    const measure = bars[i]
    if (measure.forward && stack.at(-1)?.start !== i) {
      stack.push({ start: i, pass: 1 })
      pass = 1
    }
    if (measure.ending) ending = measure.ending
    if (!ending || ending.includes(pass)) result.push(i)
    if (measure.stop) ending = null
    if (measure.backward) {
      const repeat = stack.at(-1) || { start: 0, pass: 1 }
      if (!stack.length) stack.push(repeat)
      if (repeat.pass < measure.backward) {
        pass = ++repeat.pass
        i = repeat.start
        ending = null
        continue
      }
      stack.pop()
      pass = stack.at(-1)?.pass ?? repeat.pass
    }
    i++
  }
  return result
}

function meterOf(time) {
  if (first(time, 'senza-misura')) return { label: 'Free time', beats: 0 }
  const labels = []
  let beats = 0
  const units = Array.from(time.children).filter((n) => n.localName === 'beat-type')
  const counts = Array.from(time.children).filter((n) => n.localName === 'beats')
  for (const [i, node] of counts.entries()) {
    const count = node.textContent.replace(/\s/g, '')
    const unit = Number(units[i]?.textContent)
    if (!/^\d+(\+\d+)*$/.test(count) || !(unit > 0)) return
    beats += (4 * count.split('+').reduce((sum, v) => sum + Number(v), 0)) / unit
    labels.push(count + '/' + unit)
  }
  if (beats > 0 && Number.isFinite(beats)) return { label: labels.join(' + '), beats }
  if (attr(time, 'symbol') === 'cut') return { label: '2/2', beats: 4 }
  if (attr(time, 'symbol') === 'common') return { label: '4/4', beats: 4 }
}

function dynamicName(node) {
  const d = first(node, 'dynamics')?.firstElementChild
  if (d) return d.localName === 'other-dynamics' ? d.textContent.trim() : d.localName
  // Keep case so a chord symbol like "F" is not a forte.
  return text(node, 'words')
}

function direction(node, cursor, bar, channel, state) {
  const sound = node.localName === 'sound' ? node : first(node, 'sound')
  const offset = first(sound, 'offset') || first(node, 'offset')
  const at =
    cursor +
    (attr(offset, 'sound') === 'no' ? 0 : Number(offset?.textContent || 0) / state.divisions)
  const metro = first(node, 'metronome')
  const unit = duration[text(metro, 'beat-unit')] || 1
  const mark =
    parseFloat(text(metro, 'per-minute')) * unit * (2 - 2 ** -all(metro, 'beat-unit-dot').length)
  const words = text(node, 'words').trim()
  const written = words.match(/^([♩♪𝅗𝅥])([.·]?)\s*=\s*(\d{1,3})$/u)
  const bpm =
    Number(attr(sound, 'tempo')) ||
    mark ||
    (written &&
      Number(written[3]) * { '♩': 1, '♪': 0.5, '𝅗𝅥': 2 }[written[1]] * (written[2] ? 1.5 : 1))
  if (bpm > 0) bar.tempos.push({ at, bpm })
  else if (/^(rit(ard(ando)?)?|rall(entando)?|accel(erando)?|a tempo|tempo primo)\.?$/i.test(words))
    bar.tempos.push({ at, word: words.toLowerCase() })
  const staff = Number(text(node, 'staff'))
  const outer =
    (staff === 1 && attr(node, 'placement') === 'above') ||
    (staff === 2 && attr(node, 'placement') === 'below')
  const add = (m) => bar.marks.push({ at, channel, staff, outer, ...m })
  const dynamic = dynamicMark(dynamicName(node), attr(sound, 'dynamics'))
  if (dynamic) add(dynamic)
  for (const wedge of all(node, 'wedge')) {
    const type = attr(wedge, 'type')
    const id = attr(wedge, 'number') || '1'
    if (type === 'stop') add({ stop: true, id, niente: attr(wedge, 'niente') === 'yes' })
    if (type === 'crescendo' || type === 'diminuendo')
      add({
        id,
        ramp: type === 'crescendo' ? 1 : -1,
        niente: type === 'crescendo' && attr(wedge, 'niente') === 'yes',
      })
  }
  if (/^(cresc(endo)?|dim(inuendo)?|decresc(endo)?)\.?$/i.test(words))
    add({ id: 'text', ramp: /^cresc/i.test(words) ? 1 : -1 })
  const pedal = attr(first(node, 'pedal'), 'type'),
    damper = attr(sound, 'damper-pedal')
  if (pedal === 'change') bar.pedal.push({ at, channel, down: false })
  if ((pedal && pedal !== 'continue') || damper != null) {
    const down = pedal
      ? ['start', 'sostenuto', 'resume', 'change'].includes(pedal)
      : damper === 'yes' || Number(damper) >= 50
    bar.pedal.push({ at, channel, down })
  }
}

function readBar(measure, bar, state, channel, staffHints) {
  let cursor = 0,
    lastStart = 0,
    grace = []
  const div = () => state.divisions
  for (const node of measure.children) {
    const kind = node.localName
    if (kind === 'attributes') {
      const divisions = Number(text(node, 'divisions'))
      if (divisions > 0) state.divisions = divisions
      const time = first(node, 'time')
      if (time) state.meter = meterOf(time) || state.meter
      if (state.meter) state.beats = state.meter.beats
      const transpose = first(node, 'transpose')
      if (transpose)
        state.shift =
          Number(text(transpose, 'chromatic')) + 12 * Number(text(transpose, 'octave-change'))
    } else if (kind === 'barline') {
      const repeat = first(node, 'repeat')
      if (attr(repeat, 'direction') === 'forward') bar.forward = true
      if (attr(repeat, 'direction') === 'backward')
        bar.backward = Math.min(32, Number(attr(repeat, 'times')) || 2)
      const mark = first(node, 'ending')
      if (attr(mark, 'type') === 'start')
        bar.ending = attr(mark, 'number')?.match(/\d+/g)?.map(Number)
      else if (mark) bar.stop = true
    } else if (kind === 'direction' || kind === 'sound') {
      direction(node, cursor, bar, channel, state)
    } else if (kind === 'forward' || kind === 'backup') {
      cursor = Math.max(
        0,
        cursor + ((kind === 'backup' ? -1 : 1) * Number(text(node, 'duration'))) / div(),
      )
    } else if (kind === 'note') {
      const isGrace = !!first(node, 'grace'),
        chord = !!first(node, 'chord')
      const dots = all(node, 'dot').length
      const ratio =
        (Number(text(node, 'normal-notes')) || 1) / (Number(text(node, 'actual-notes')) || 1)
      const notated = (duration[text(node, 'type')] || 0) * (2 - 2 ** -dots) * ratio
      const len = isGrace
        ? 0
        : Number(text(node, 'duration')) / div() ||
          (attr(first(node, 'rest'), 'measure') === 'yes' && state.beats) ||
          notated ||
          (first(node, 'rest') ? state.beats : 0)
      let at = chord ? lastStart : cursor
      if (!chord && !isGrace) {
        lastStart = cursor
        cursor += len
      }
      const p = first(node, 'pitch')
      if (!isGrace) bar.length = Math.max(bar.length, at + len, cursor)
      if (first(node, 'fermata') && len > 0)
        bar.holds.push({ at: at + len, beats: Math.min(2, len * 0.5) })
      if (!p || first(node, 'cue')) continue
      const n =
        12 * (1 + Number(text(p, 'octave'))) +
        pitch[text(p, 'step')] +
        Math.round(Number(text(p, 'alter'))) +
        state.shift
      const voice = text(node, 'voice') || '1'
      const staff = Number(text(node, 'staff')) || 1
      const hint = staffHints ? Number(staff === 1) : null
      const ties = [...all(node, 'tie'), ...all(node, 'tied')].map((t) => attr(t, 'type'))
      const gate = first(node, 'staccatissimo')
        ? 0.26
        : first(node, 'staccato')
          ? 0.5
          : first(node, 'tenuto')
            ? 1
            : 0.965
      const factor = first(node, 'strong-accent') ? 1.32 : first(node, 'accent') ? 1.15 : 1
      const e = {
        at,
        n,
        channel,
        hint,
        staff,
        factor,
        explicit: velocity(attr(node, 'dynamics')),
        local: dynamicMark(dynamicName(node)),
        gate,
        voice,
        start: ties.includes('start') || ties.includes('continue'),
        stop: ties.includes('stop') || ties.includes('continue'),
      }
      if (isGrace) {
        grace.push(e)
        continue
      }
      if (grace.length && len > 0) {
        const step = Math.min(0.1, (len * 0.36) / grace.length)
        for (const g of grace) {
          bar.notes.push({ ...g, at, end: at + step, factor: g.factor * 0.8 })
          at += step
        }
        grace = []
      }
      if (len > 0) bar.notes.push({ ...e, at, end: lastStart + len })
    }
    bar.length = Math.max(bar.length, cursor)
  }
  if (state.meter && !bar.meter) bar.meter = state.meter
  bar.beats = bar.meter?.beats ?? state.beats
  if (attr(measure, 'implicit') === 'yes' || attr(measure, 'non-controlling') === 'yes')
    bar.partial = true
  bar.number ??= attr(measure, 'number') || undefined
}

export function readScore(root) {
  const title = text(root, 'work-title') || text(root, 'movement-title')
  const composer = all(root, 'creator')
    .find((c) => attr(c, 'type') === 'composer')
    ?.textContent.trim()
  const parts = partsOf(root)
  const bars = []
  for (const [channel, measures] of parts.entries()) {
    const state = { divisions: 1, beats: 4, shift: 0 }
    const staffHints = measures.some(
      (m) =>
        Number(text(m, 'staves')) > 1 || all(m, 'staff').some((s) => Number(s.textContent) > 1),
    )
    measures.forEach((measure, i) => {
      const bar = (bars[i] ??= {
        notes: [],
        tempos: [],
        pedal: [],
        length: 0,
        marks: [],
        holds: [],
      })
      readBar(measure, bar, state, channel, staffHints)
    })
  }
  const notes = [],
    pedal = [],
    tempos = [],
    holds = [],
    measures = [],
    ties = new Map()
  for (const [i, bar] of bars.entries()) {
    // A pickup and explicitly split measures may legitimately be short.
    if (!bar.length) bar.length = bar.beats
    else if (i && !bar.partial && bar.meter && !bar.backward && i < bars.length - 1)
      bar.length = Math.max(bar.length, bar.beats)
  }
  applyExpression(bars)
  performanceTempos(bars)
  let length = 0,
    previous = -1
  for (const i of orderOf(bars)) {
    const bar = bars[i]
    if (i <= previous) {
      ties.clear()
      tempos.push({ at: length, bpm: bar.initialTempo })
    }
    previous = i
    measures.push({ at: length, number: bar.number || String(i + 1), meter: bar.meter?.label })
    for (const h of bar.holds) holds.push({ ...h, at: length + h.at })
    for (const e of bar.tempos) tempos.push({ ...e, at: length + e.at })
    for (const e of bar.pedal) pedal.push({ ...e, at: length + e.at })
    for (const note of bar.notes) {
      const key = note.channel + '|' + note.staff + '|' + note.voice + '|' + note.n
      const tied = note.stop && ties.get(key)
      const e = tied || { ...note, at: length + note.at }
      e.end = length + note.end
      if (!tied) notes.push(e)
      else e.gate = note.gate
      if (note.start) ties.set(key, e)
      else ties.delete(key)
    }
    length += bar.length
    if (notes.length > 40000 || pedal.length + tempos.length > 100000)
      throw new ImportError('Try exporting one movement at a time.')
  }
  return {
    title,
    composer,
    notes,
    pedal,
    tempos,
    measures,
    holds,
    length,
    defaultBpm: 96,
    format: 'MusicXML',
  }
}
