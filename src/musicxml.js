import {
  readNavigation,
  readSimile,
  fillSimiles,
  playbackOrder,
  ImportError,
} from './navigation.js'
import { applyExpression, dynamicMark, velocity } from './expression.js'
import { performanceTempos } from './tempo.js'

// MusicXML timing is a cursor shared by the voices of one part. Resolve
// backups and forwards within each bar before joining the parts together.
export { ImportError }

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
  const d = first(node, 'dynamics')?.children[0]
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
  const initial = state.meter
  const changes = []
  const columns = state.checkScan ? new Map() : null
  for (const node of measure.children) {
    const kind = node.localName
    if (kind === 'attributes') {
      for (const style of all(node, 'measure-style')) readSimile(style, state)
      const divisions = Number(text(node, 'divisions'))
      if (divisions > 0) state.divisions = divisions
      for (const time of all(node, 'time')) {
        const meter = meterOf(time)
        if (!meter) continue
        const staff = Number(attr(time, 'number'))
        if (staff) state.staffBeats.set(staff, meter.beats)
        else state.staffBeats.clear()
        // The upper staff supplies the displayed meter when staves
        // disagree. The lower staff still has its own full-measure rests.
        if (!staff || staff === 1 || (!state.meter && !changes.length)) {
          changes.push({ at: cursor, meter })
          state.beats = meter.beats
        }
      }
      // Pitch is already spelled in MusicXML. Never shift it on a clef
      // change. Instrument transpositions can be specific to one staff.
      for (const transpose of all(node, 'transpose')) {
        const staff = Number(attr(transpose, 'number'))
        const shift =
          Number(text(transpose, 'chromatic')) + 12 * Number(text(transpose, 'octave-change'))
        if (!staff) state.shifts.clear()
        state.shifts.set(staff, shift)
      }
    } else if (kind === 'barline') {
      readNavigation(node, bar, channel)
      const repeat = first(node, 'repeat')
      if (attr(repeat, 'direction') === 'forward') bar.forward = true
      if (attr(repeat, 'direction') === 'backward') {
        bar.backward = Math.max(1, Math.min(32, Number(attr(repeat, 'times')) || 2))
        if (attr(repeat, 'after-jump')) bar.afterJump = attr(repeat, 'after-jump') === 'yes'
      }
      const mark = first(node, 'ending')
      if (attr(mark, 'type') === 'start')
        bar.ending = attr(mark, 'number')?.match(/\d+/g)?.map(Number)
      else if (mark) bar.stop = true
    } else if (kind === 'direction' || kind === 'sound') {
      readNavigation(node, bar, channel)
      direction(node, cursor, bar, channel, state)
    } else if (kind === 'forward' || kind === 'backup') {
      cursor = Math.max(
        0,
        cursor + ((kind === 'backup' ? -1 : 1) * Number(text(node, 'duration'))) / div(),
      )
    } else if (kind === 'note') {
      const isGrace = !!first(node, 'grace'),
        chord = !!first(node, 'chord')
      const staff = Number(text(node, 'staff')) || 1
      const beats = state.staffBeats.get(staff) ?? state.beats
      const dots = all(node, 'dot').length
      const ratio =
        (Number(text(node, 'normal-notes')) || 1) / (Number(text(node, 'actual-notes')) || 1)
      const notated = (duration[text(node, 'type')] || 0) * (2 - 2 ** -dots) * ratio
      const len = isGrace
        ? 0
        : Number(text(node, 'duration')) / div() ||
          (attr(first(node, 'rest'), 'measure') === 'yes' && beats) ||
          notated ||
          (first(node, 'rest') ? beats : 0)
      let at = chord ? lastStart : cursor
      if (!chord && !isGrace) {
        lastStart = cursor
        cursor += len
      }
      const p = first(node, 'pitch')
      if (!isGrace) bar.length = Math.max(bar.length, at + len, cursor)
      if (first(node, 'fermata') && len > 0)
        bar.holds.push({ at: at + len, beats: Math.min(2, len * 0.5) })
      // A bad voice split can move the cursor backwards in a visually
      // continuous line, even when the other hand fills the entire bar.
      if (columns && !isGrace && !chord && node.hasAttribute('default-x')) {
        const x = Number(attr(node, 'default-x'))
        const prev = columns.get(staff)
        const voice = text(node, 'voice')
        if (prev && voice !== prev.voice && x > prev.x + 8 && at < prev.end - 1e-6)
          bar.overlap = true
        columns.set(staff, { x, end: at + len, voice })
      }
      if (!p || first(node, 'cue')) continue
      const n =
        12 * (1 + Number(text(p, 'octave'))) +
        pitch[text(p, 'step')] +
        Math.round(Number(text(p, 'alter'))) +
        (state.shifts.get(staff) ?? state.shifts.get(0) ?? 0)
      const voice = text(node, 'voice') || '1'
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
  for (const [staff, count] of state.patterns) bar.copies.push({ staff, count, channel })
  if (columns?.size === 1 && !bar.copies.length) bar.missingStaff = true
  // Resolve changes by musical time, including directions encountered
  // after a backup to a second voice. A split bar ends where written.
  if (initial && !bar.meter) bar.meter = initial
  for (const { at, meter } of changes.sort((a, b) => a.at - b.at)) {
    if (at < 1e-7) {
      if (!channel || !bar.meter) bar.meter = meter
    } else if (!bar.changes.has(at) || !channel) {
      bar.changes.set(at, meter)
      bar.partial = true
    }
    state.meter = meter
    state.beats = meter.beats
  }
  bar.beats = bar.meter?.beats ?? state.beats
  const written = measure.parentNode.localName === 'measure' ? measure.parentNode : measure
  if (attr(written, 'implicit') === 'yes' || attr(written, 'non-controlling') === 'yes')
    bar.partial = true
  bar.number ??= attr(written, 'number') || undefined
}

export function readScore(root) {
  const title = text(root, 'work-title') || text(root, 'movement-title')
  const composer = all(root, 'creator')
    .find((c) => attr(c, 'type') === 'composer')
    ?.textContent.trim()
  const parts = partsOf(root)
  const scan = all(root, 'software').some((node) => /^Audiveris\b/.test(node.textContent))
  const bars = []
  for (const [channel, measures] of parts.entries()) {
    const state = {
      checkScan: scan && parts.length === 1 && text(root, 'staves') === '2',
      divisions: 1,
      beats: 4,
      shifts: new Map(),
      staffBeats: new Map(),
      patterns: new Map(),
    }
    const staffHints = measures.some(
      (m) =>
        Number(text(m, 'staves')) > 1 || all(m, 'staff').some((s) => Number(s.textContent) > 1),
    )
    measures.forEach((measure, i) => {
      const bar = (bars[i] ??= {
        nav: {},
        copies: [],
        notes: [],
        tempos: [],
        pedal: [],
        length: 0,
        marks: [],
        changes: new Map(),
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
  const warnings = new Set()
  const scanIssues = new Map()
  if (scan) {
    for (const field of all(root, 'miscellaneous-field')) {
      if (attr(field, 'name') !== 'piano-scan-review') continue
      const match = field.textContent.match(/^Bar (.+?) — /)
      if (match) scanIssues.set(match[1], field.textContent)
    }
  }
  const warn = (i, message) => warnings.add('Bar ' + (bars[i]?.number || i + 1) + ' — ' + message)
  fillSimiles(bars, warn)
  for (const [i, bar] of bars.entries()) {
    if (scanIssues.has(bar.number)) warnings.add(scanIssues.get(bar.number))
    else if (
      scan &&
      bar.meter &&
      bar.beats &&
      !bar.partial &&
      !bar.backward &&
      i &&
      i < bars.length - 1 &&
      Math.abs(bar.length - bar.beats) > 1e-6
    ) {
      warn(
        i,
        'Recognized ' +
          Number(bar.length.toFixed(3)) +
          ' quarter beats in ' +
          bar.meter.label +
          '. Check the rhythm and time signature.',
      )
    } else if (bar.missingStaff)
      warn(i, 'Only one staff was read. Check for a missing note or rest.')
    else if (bar.overlap)
      warn(i, 'Separate voices overlap in the scan. Check the rhythm against the page.')
    // A pickup and explicitly split measures may legitimately be short.
    if (!bar.length) bar.length = bar.beats
    else if (i && !bar.partial && bar.meter && !bar.backward && i < bars.length - 1)
      bar.length = Math.max(bar.length, bar.beats)
  }
  // Resolve expression on the performed route. Skipped endings must
  // not contribute a tempo, pedal or dynamic to the next passage.
  const route = playbackOrder(bars, warn)
  const sections = []
  const entries = new Map(),
    performedStarts = new Set()
  let count = 0,
    controls = 0
  const performed = route.map((i, index) => {
    const bar = bars[i]
    count += bar.notes.length
    controls += bar.marks.length + bar.pedal.length + bar.tempos.length + bar.holds.length
    if (count > 40000 || controls > 100000)
      throw new ImportError('Try exporting one movement at a time.')
    const jump = index > 0 && i !== route[index - 1] + 1
    const restore = jump && i <= route[index - 1] ? entries.get(i) : undefined
    if (restore != null) performedStarts.add(restore)
    if (!entries.has(i)) entries.set(i, index)
    return { ...bar, i, jump, restore, notes: bar.notes.map((n) => ({ ...n })) }
  })
  for (const index of performedStarts) performed[index].capture = true
  applyExpression(performed)
  performanceTempos(performed)
  let length = 0
  const down = new Set(),
    saved = new Map()
  for (const [index, bar] of performed.entries()) {
    const i = bar.i
    if (bar.jump) {
      ties.clear()
      for (const channel of down) pedal.push({ at: length, channel, down: false })
      if (bar.restore != null) {
        down.clear()
        for (const channel of saved.get(bar.restore)) down.add(channel)
        tempos.push({ at: length, bpm: bar.initialTempo })
      }
      for (const channel of down) pedal.push({ at: length, channel, down: true })
    }
    if (bar.capture) saved.set(index, [...down])
    const number = bar.number || String(i + 1)
    if (!index || bar.jump) {
      const prev = performed[index - 1]?.nav
      const via = !prev
        ? 'Start'
        : prev.tocoda?.target === i
          ? 'To Coda'
          : prev.ds?.target === i
            ? 'D.S.'
            : prev.dc?.target === i
              ? 'D.C.'
              : bar.restore != null
                ? 'Repeat'
                : 'Ending'
      sections.push({ at: length, from: number, via })
    }
    sections.at(-1).to = number
    measures.push({ at: length, number, meter: bar.meter?.label })
    for (const [at, meter] of bar.changes) {
      if (at < bar.length - 1e-7) measures.push({ at: length + at, number, meter: meter.label })
    }
    for (const h of bar.holds) holds.push({ ...h, at: length + h.at })
    for (const e of bar.tempos) tempos.push({ ...e, at: length + e.at })
    for (const e of bar.pedal.sort((a, b) => a.at - b.at)) {
      if (e.down) down.add(e.channel)
      else down.delete(e.channel)
      pedal.push({ ...e, at: length + e.at })
    }
    for (const note of bar.notes.sort((a, b) => a.at - b.at)) {
      const key = note.channel + '|' + note.staff + '|' + note.voice + '|' + note.n
      // A voice can cross the grand staff during a tie. Require the
      // same pitch, part, voice and exact continuation time.
      let tied
      if (note.stop) {
        const other = note.channel + '|' + (3 - note.staff) + '|' + note.voice + '|' + note.n
        for (const candidate of [key, other]) {
          const start = ties.get(candidate)
          if (start && Math.abs(start.end - length - note.at) < 1e-6) {
            tied = start
            ties.delete(candidate)
            break
          }
        }
      }
      const e = tied || { ...note, at: length + note.at }
      e.end = length + note.end
      if (performed[index + 1]?.jump && note.end >= bar.length - 1e-7) e.releaseAtJump = true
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
    warnings: [...warnings],
    sections,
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
