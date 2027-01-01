import { parseMidi } from 'midi-file'
import { unzipSync } from 'fflate'
import { handSpan, keyX } from './score.js'
import { readScore, ImportError } from './musicxml.js'

const maxBytes = 16 * 1024 * 1024
const maxNotes = 40000
const byTime = (a, b) => a.at - b.at

function xml(bytes) {
  const encoding = bytes[0] === 255 ? 'utf-16le' : bytes[0] === 254 ? 'utf-16be' : 'utf-8'
  let source = new TextDecoder(encoding).decode(bytes)
  const declared = source.match(/^\s*<\?xml[^>]*encoding=["']([^"']+)/i)?.[1]
  if (declared && encoding === 'utf-8' && !/^utf-?8$/i.test(declared)) {
    source = new TextDecoder(declared).decode(bytes)
  }
  if (/<!ENTITY/i.test(source))
    throw new ImportError('Please export the score without custom XML entities.')
  const doc = new DOMParser().parseFromString(source, 'application/xml')
  if (doc.querySelector('parsererror'))
    throw new ImportError('This XML file is damaged or incomplete.')
  return doc.documentElement
}

function unpack(bytes) {
  // Read only the manifest and the score. Leave images and other attachments compressed.
  function entry(path) {
    let size = 0
    const result = unzipSync(bytes, {
      filter(file) {
        if (file.name !== path) return false
        size += file.originalSize
        if (size > maxBytes) throw new ImportError('The uncompressed score exceeds 16 MB.')
        return true
      },
    })
    if (!Object.hasOwn(result, path))
      throw new ImportError('This MXL archive is missing its score or manifest.')
    return xml(result[path])
  }
  const manifest = entry('META-INF/container.xml')
  const path = manifest.getElementsByTagNameNS('*', 'rootfile')[0]?.getAttribute('full-path')
  if (!path) throw new ImportError('No MusicXML score was listed in this archive.')
  return entry(path)
}

function midi(bytes) {
  const { header, tracks } = parseMidi(bytes)
  if (header.format > 1)
    throw new ImportError('Export the MIDI as type 0 or 1 for synchronized playback.')
  if (tracks.length !== header.numTracks) throw new ImportError('The MIDI file is incomplete.')
  const fps = header.framesPerSecond === 29 ? 30000 / 1001 : header.framesPerSecond
  const unit = header.ticksPerBeat || fps * header.ticksPerFrame
  const notes = [],
    tempos = [],
    measures = [],
    pedal = [],
    lanes = new Map()
  let length = 0
  for (const [index, track] of tracks.entries()) {
    let tick = 0
    const pressed = new Map()
    const release = (key, at) => {
      const e = pressed.get(key)
      if (e) {
        e.end = Math.max(e.at + 1 / unit, at)
        pressed.delete(key)
      }
    }
    for (const m of track) {
      tick += m.deltaTime
      const at = tick / unit
      const channel = m.channel
      if (m.type === 'timeSignature')
        measures.push({ at, meter: m.numerator + '/' + m.denominator })
      if (m.type === 'setTempo' && header.ticksPerBeat)
        tempos.push({ at, bpm: 60000000 / m.microsecondsPerBeat })
      if (channel === 9) continue
      if (m.type === 'controller' && m.controllerType === 64)
        pedal.push({ at, channel, down: m.value >= 64 })
      if (m.type !== 'noteOn' && m.type !== 'noteOff') continue
      const n = m.noteNumber,
        key = channel * 128 + n
      release(key, at)
      if (m.type === 'noteOn') {
        const lane = index * 16 + channel
        const note = { n, channel, lane, at, v: m.velocity / 127 }
        pressed.set(key, note)
        notes.push(note)
        const stats = lanes.get(lane) || { total: 0, count: 0 }
        stats.total += n
        stats.count++
        lanes.set(lane, stats)
      }
    }
    length = Math.max(length, tick / unit)
    for (const [key, e] of pressed) release(key, Math.max(tick / unit, e.at + 0.25))
  }
  if (lanes.size === 2) {
    const [low, high] = [...lanes.entries()].sort(
      (a, b) => a[1].total / a[1].count - b[1].total / b[1].count,
    )
    if (high[1].total / high[1].count - low[1].total / low[1].count > 4)
      for (const note of notes) note.hint = Number(note.lane === high[0])
  }
  return {
    notes,
    measures,
    tempos,
    pedal,
    length,
    defaultBpm: header.ticksPerBeat ? 120 : 60,
    format: 'MIDI',
  }
}

// Both readers use quarter-note units. Convert starts, releases and pedal changes
// on the same piecewise clock, including sustained notes crossing a tempo change.
function tempoClock(changes, defaultBpm, holds = []) {
  const map = [{ at: 0, time: 0, step: 60 / defaultBpm }]
  // A fermata is often written above and below the piano system. Hold
  // both hands once, then resume together at the next onset.
  const pauses = new Map()
  for (const { at, beats } of holds) {
    const key = +at.toFixed(7)
    pauses.set(key, Math.max(pauses.get(key) || 0, beats))
  }
  const points = Array.from(pauses, ([at, pause]) => ({ at, pause })).concat(changes)
  for (const { at, bpm, pause } of points.sort(byTime)) {
    if ((!pause && (!Number.isFinite(bpm) || bpm <= 0)) || !Number.isFinite(at) || at < 0) continue
    const prev = map.at(-1)
    map.push({
      at,
      time: prev.time + (at - prev.at + (pause || 0)) * prev.step,
      step: pause ? prev.step : 60 / bpm,
    })
  }
  return (at) => {
    let lo = 0,
      hi = map.length
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1
      if (map[mid].at <= at + 1e-7) lo = mid
      else hi = mid
    }
    const point = map[lo]
    return point.time + (at - point.at) * point.step
  }
}

function sustain(notes, changes, length) {
  const held = new Map(),
    intervals = new Map()
  for (const { channel, at, down } of changes.sort(byTime)) {
    if (!down && held.has(channel)) {
      const ranges = intervals.get(channel) || []
      ranges.push([held.get(channel), at])
      intervals.set(channel, ranges)
      held.delete(channel)
    } else if (down && !held.has(channel)) held.set(channel, at)
  }
  for (const [channel, at] of held) {
    const ranges = intervals.get(channel) || []
    ranges.push([at, length])
    intervals.set(channel, ranges)
  }
  const cursors = new Map()
  for (const note of [...notes].sort((a, b) => a.end - b.end)) {
    if (note.releaseAtJump) continue
    const ranges = intervals.get(note.channel)
    if (!ranges) continue
    let i = cursors.get(note.channel) || 0
    while (i < ranges.length && ranges[i][1] <= note.end) i++
    cursors.set(note.channel, i)
    if (i < ranges.length && ranges[i][0] <= note.end) note.pedalEnd = ranges[i][1]
  }
}

// Keep the least costly path into each possible split of the next chord.
// A hand that will be needed in the bass can start moving while the other
// finishes a treble run, even when that run is printed on the lower staff.
function distribute(events) {
  let paths = [
    {
      cost: 0,
      hands: [
        { x: 17, at: -10 },
        { x: 28, at: -10 },
      ],
    },
  ]
  for (let i = 0; i < events.length; ) {
    let j = i + 1
    const at = events[i].at
    while (j < events.length && events[j].at - at <= 0.02) j++
    const chord = events.slice(i, j).sort((a, b) => a.x - b.x)
    const choices = []
    for (let k = 0; k <= chord.length; k++) {
      let cost = 0,
        excess = 0
      const active = []
      for (const hand of [0, 1]) {
        const a = hand ? k : 0,
          b = hand ? chord.length : k
        if (a === b) continue
        const width = chord[b - 1].x - chord[a].x
        active[hand] = { x: (chord[a].x + chord[b - 1].x) / 2, at }
        excess += Math.max(0, b - a - 5) ** 2 + Math.max(0, width - handSpan) ** 2
        cost += 1.8 + 0.2 * Math.max(0, width - 4) ** 2
        for (let u = a; u < b; u++) {
          const e = chord[u]
          if (e.hint != null && e.hint !== hand) cost += 8
          cost += Math.max(0, hand ? 58 - e.n : e.n - 62) * 0.2
        }
      }
      // Always choose a physically playable split when one exists.
      cost += 100 * excess
      if (k && k < chord.length) cost += 5 * Math.max(0, 2 - chord[k].x + chord[k - 1].x) ** 2
      let best
      for (const prev of paths) {
        const hands = prev.hands.map((last, h) => active[h] || last)
        let score = prev.cost + cost
        for (const [h, last] of prev.hands.entries()) {
          if (!active[h]) continue
          const travel = Math.abs(hands[h].x - last.x)
          const dt = Math.max(0.1, at - last.at)
          score +=
            (0.24 * travel) / Math.max(0.23, dt) + 0.12 * Math.max(0, travel - 4 - 23 * dt) ** 2
        }
        const gap = hands[1].x - hands[0].x
        const lag = Math.abs(hands[0].at - hands[1].at)
        score += Math.max(0, 1 - lag / 0.46) * 2 * Math.max(0, 2 - gap) ** 2
        if (!best || score < best.cost)
          best = { hands, cost: score, prev, k, chord, playable: excess === 0 }
      }
      choices.push(best)
    }
    const playable = choices.filter((c) => c.playable)
    paths = playable.length ? playable : choices
    i = j
  }
  const groups = []
  for (let path = paths.reduce((a, b) => (a.cost < b.cost ? a : b)); path.prev; path = path.prev) {
    const { chord, k } = path
    groups.push(chord)
    const level = Math.min(1, (4 / chord.length) ** 0.36)
    chord.forEach((e, index) => {
      if (level < 1) e.balance = level
      e.hand = Number(index >= k)
    })
  }
  planCrossings(groups.reverse())
  for (const e of events) delete e.hint
}

// A pitch split would swap players in the middle of an accompaniment.
// Look for short excursions on a distinct staff/track that return home
// while the other part stays in the middle. Mirror the test for RH over LH.
function planCrossings(groups) {
  for (const hand of [0, 1]) {
    const dir = hand ? -1 : 1
    const strokes = []
    let anchor
    for (const [index, group] of groups.entries()) {
      const notes = group.filter((e) => e.hint === hand)
      const other = group.filter((e) => e.hint === 1 - hand)
      if (other.length) anchor = other
      if (!notes.length) continue
      const xs = notes.map((e) => dir * e.x)
      strokes.push({
        index,
        at: group[0].at,
        notes,
        anchor,
        lo: Math.min(...xs),
        hi: Math.max(...xs),
      })
    }
    for (let i = 1; i < strokes.length - 1; i++) {
      const home = strokes[i - 1],
        first = strokes[i]
      if (first.lo - home.hi < 8 || home.notes.some((e) => e.hand !== hand)) continue
      let low = first.lo
      for (let j = i; j < Math.min(i + 6, strokes.length - 1); j++) {
        const last = strokes[j],
          back = strokes[j + 1]
        low = Math.min(low, last.lo)
        if (low - home.hi < 8 || last.at - first.at > 2.5) break
        if (low - back.hi < 8 || back.notes.some((e) => e.hand !== hand)) continue
        // Reserve enough time to lift clear and land on each side.
        const out = first.at - home.at,
          ret = back.at - last.at
        if (
          Math.max(out, ret) > 2.5 ||
          out < 0.12 + (first.hi - home.lo) / 36 ||
          ret < 0.12 + (last.hi - back.lo) / 36
        )
          continue
        const passage = groups.slice(home.index, back.index + 1)
        if (
          passage.some(
            (group) =>
              group.some((e) => e.hint == null || e.over) ||
              [0, 1].some((h) => {
                const part = group.filter((e) => e.hint === h)
                return part.length > 5 || (part.length && part.at(-1).x - part[0].x > handSpan)
              }),
          )
        )
          continue
        const middle = passage.flat().filter((e) => e.hint !== hand)
        if (home.anchor?.some((e) => e.at < home.at - 0.02 && e.at + e.dur > home.at))
          middle.push(...home.anchor)
        if (
          !middle.some((e) => e.at <= first.at + 0.04 && e.at + e.dur >= first.at - 0.12) ||
          !middle.some((e) => e.at <= last.at + 0.04 && e.at + e.dur >= last.at - 0.12)
        )
          continue
        const xs = middle.map((e) => e.x * dir)
        if (
          Math.min(...xs) < Math.max(home.hi, back.hi) + 3.5 ||
          Math.max(...xs) > low - 5 ||
          Math.max(...xs) - Math.min(...xs) > 5
        )
          continue
        for (const group of passage) for (const e of group) e.hand = e.hint
        for (let k = i; k <= j; k++) for (const e of strokes[k].notes) e.over = true
        i = j + 1
        break
      }
    }
  }
}

function convert(data, filename) {
  const { tempos, notes, pedal, length, format, composer, title } = data
  if (notes.length > maxNotes)
    throw new ImportError('This score exceeds 40,000 notes. Try exporting one movement.')
  const seconds = tempoClock(tempos, data.defaultBpm, data.holds)
  const playable = notes
    .filter(
      (e) =>
        e.n >= 21 && e.n <= 108 && Number.isInteger(e.n) && e.end > e.at && Number.isFinite(e.at),
    )
    .sort(byTime)
  if (!playable.length)
    throw new ImportError('No playable notes were found in the piano range A0–C8.')
  sustain(playable, pedal, length)
  const offset = 0.1 - seconds(playable[0].at)
  let end = 0
  const events = [],
    keys = new Map()
  for (const note of playable) {
    const { n, hint } = note
    const at = seconds(note.at) + offset
    const dur = Math.max(0.032, (seconds(note.end) - seconds(note.at)) * (note.gate ?? 1))
    const release = Math.max(at + dur, note.pedalEnd != null ? seconds(note.pedalEnd) + offset : 0)
    const v = Math.max(0.06, Math.min(0.91, note.v))
    if (![at, dur, release, v].every(Number.isFinite))
      throw new ImportError('Invalid note timing or dynamics.')
    end = Math.max(end, release)
    const prev = keys.get(n)
    if (prev && at - prev.at < 0.014) {
      prev.dur = Math.max(prev.dur, at - prev.at + dur)
      prev.pedal = Math.max(prev.pedal, release)
      prev.v = Math.max(prev.v, v)
      continue
    }
    if (prev) {
      prev.dur = Math.min(prev.dur, at - prev.at)
      prev.pedal = Math.min(prev.pedal, at)
    }
    const e = { n, x: keyX(n), at, dur, v, pedal: release, hint, dynamic: note.dynamic }
    keys.set(n, e)
    events.push(e)
  }
  if (end > 4 * 3600)
    throw new ImportError('The score is longer than four hours. Try exporting one movement.')
  distribute(events)
  const timeline = (items) => items.sort(byTime).map((m) => ({ ...m, at: seconds(m.at) + offset }))
  return {
    warnings: data.warnings || [],
    sections: timeline(data.sections || []),
    measures: timeline(data.measures),
    tempos: timeline(tempos),
    title: title || filename.replace(/\.[^.]+$/, '') || 'Untitled',
    composer,
    format,
    events,
    scoreEnd: seconds(length) + offset,
    duration: end + 2.35,
    imported: true,
    omitted: notes.length - playable.length,
  }
}

export async function importScore(file) {
  if (file.size > maxBytes) throw new ImportError('Choose a score smaller than 16 MB.')
  const bytes = new Uint8Array(await file.arrayBuffer())
  const head = String.fromCharCode(...bytes.subarray(0, 4))
  if (head === '%PDF' || /\.(pdf|png|jpe?g|heic|webp|tiff?)$/i.test(file.name))
    throw new ImportError(
      'Convert printed music to MusicXML first. This player reads MusicXML, MXL and MIDI.',
    )
  try {
    if (head === 'MThd') return convert(midi(bytes), file.name)
    if (head.startsWith('PK')) return convert(readScore(unpack(bytes)), file.name)
    if (/\.(musicxml|xml)$/i.test(file.name) || /^\s*</.test(head))
      return convert(readScore(xml(bytes)), file.name)
    throw new ImportError('Choose a MusicXML (.musicxml, .xml, .mxl) or MIDI (.mid, .midi) file.')
  } catch (err) {
    if (err instanceof ImportError) throw err
    throw new ImportError(
      'Could not read this score. Try exporting it again as MusicXML or standard MIDI.',
    )
  }
}
