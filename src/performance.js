// Derive a repeatable performance without changing the imported notation.
// Timing is shared by the piano, falling notes and hand choreography.
const cache = new WeakMap()
export function perform(piece) {
  if (piece.format === 'MIDI') return piece
  if (cache.has(piece)) return cache.get(piece)
  const written = piece.format === 'MusicXML'
  const src = piece.events
  const anchors = written
    ? [
        ...new Set([
          src[0].at,
          ...piece.measures.map((m) => m.at),
          ...piece.tempos.map((m) => m.at),
          piece.scoreEnd,
        ]),
      ].sort((a, b) => a - b)
    : []
  // Stretch the approach to a phrase ending, paying back the time
  // inside the same interval. The derivative stays positive, even
  // for very short intervals in an encoded tempo curve.
  function time(t) {
    if (!written) return t
    let lo = 0,
      hi = anchors.length
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (anchors[mid] <= t) lo = mid + 1
      else hi = mid
    }
    if (!lo || lo === anchors.length) return t
    const span = anchors[lo] - anchors[lo - 1]
    const phase = (t - anchors[lo - 1]) / span
    const depth = Math.min(0.031, span * 0.012)
    return (
      t -
      depth *
        Math.sin(Math.PI * phase) *
        (0.68 + 0.32 * Math.cos(lo * 1.7) - 0.4 * Math.cos(Math.PI * phase))
    )
  }
  const events = []
  let lastTop,
    lastAt = -Infinity
  for (let i = 0; i < src.length; ) {
    let j = i + 1
    const onset = src[i].at
    while (j < src.length && src[j].at - onset < 0.00001) j++
    const group = src.slice(i, j)
    const top = group.reduce((a, b) => (a.n > b.n ? a : b))
    const both = group.some((e) => e.hand !== top.hand)
    const gap = (src[j]?.at ?? Infinity) - onset
    const entry = onset - lastAt > 0.72
    const rise = entry ? 0 : Math.tanh((top.n - lastTop) / 5)
    const emphasis = (entry ? 0.04 : 0) + 0.04 * rise + (gap > 0.7 ? 0.025 : 0)
    // Let the bass lead slightly on two-handed attacks. Keep all
    // fingers of one hand together and leave fast ornaments alone.
    const lag =
      written && both && gap > 0.05
        ? Math.min(0.006 + 0.003 * rise, ...group.map((e) => e.dur * 0.12))
        : 0
    for (const e of group) {
      const delay = e.hand ? lag : 0
      const at = time(e.at) + delay
      const dur = time(e.at + e.dur) - at
      const pedal = Math.max(at + dur, time(e.pedal))
      const voice =
        e === top ? emphasis + (both ? 0.045 : 0) : e.hand === top.hand ? -0.065 : -0.085
      const touch = written ? voice + 0.022 * Math.sin(onset * 2.04 + e.hand) : voice * 0.48
      const v = Math.min(1, Math.max(0.05, e.v * (1 + touch)))
      events.push({ ...e, at, dur, pedal, v })
    }
    lastTop = top.n
    lastAt = onset
    i = j
  }
  events.sort((a, b) => a.at - b.at)
  const result = { ...piece, events }
  cache.set(piece, result)
  return result
}
