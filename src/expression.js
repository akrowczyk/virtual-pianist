// MusicXML directions can occur after the notes they affect, especially
// after a backup to the other staff. Resolve them in written musical time.
const levels = {
  pppppp: 0.12,
  ppppp: 0.16,
  pppp: 0.2,
  ppp: 0.27,
  pp: 0.35,
  p: 0.43,
  mp: 0.52,
  mf: 0.63,
  f: 0.72,
  ff: 0.8,
  fff: 0.87,
  ffff: 0.9,
  fffff: 0.91,
  ffffff: 0.91,
  n: 0.06,
}
const attacks = {
  sf: 0.79,
  sfz: 0.85,
  sffz: 0.91,
  fz: 0.83,
  rf: 0.78,
  rfz: 0.83,
  fp: 0.75,
  sfp: 0.83,
  sfpp: 0.87,
}
const after = { fp: 'p', sfp: 'p', sfpp: 'pp' }
const byTime = (a, b) => a.at - b.at
const epsilon = 1e-7
export const velocity = (value) =>
  value == null || value === ''
    ? undefined
    : Math.min(0.91, Math.max(0.06, (Number(value) * 0.9) / 127)) || undefined

export function dynamicMark(name, amount) {
  const v = velocity(amount)
  if (Object.hasOwn(attacks, name))
    return { name, hit: v ?? attacks[name], level: levels[after[name]] }
  if (Object.hasOwn(levels, name) || v != null) return { name, level: v ?? levels[name] }
}

// One envelope per part by default. Distinct markings for the two staves
// at one position, or a marking outside the grand staff, can be independent.
function perform(notes, marks) {
  const stops = new Map(),
    snapshots = new Map()
  let nextLevel, nextRamp
  for (let i = marks.length - 1; i >= 0; i--) {
    const m = marks[i]
    if (m.restore != null) {
      nextRamp = m
      nextLevel = undefined
      stops.clear()
    }
    if (m.stop) stops.set(m.id, m)
    if (m.level != null) nextLevel = m
    if (!m.ramp) continue
    const stop = stops.get(m.id)
    stops.delete(m.id)
    const end = Math.min(stop?.at ?? Infinity, nextLevel?.at ?? Infinity, nextRamp?.at ?? Infinity)
    m.until = Number.isFinite(end) && end > m.at + epsilon ? end : m.barEnd
    // Optical recognition sometimes drops a wedge end. Don't ramp across
    // unrelated passages before the next marking.
    if (!stop && m.until > m.barEnd + m.beats) m.until = m.barEnd
    m.target =
      stop?.niente && stop.at === m.until
        ? 0.06
        : nextLevel && nextLevel.at <= m.until + 0.5 + epsilon
          ? nextLevel.level
          : undefined
    if (m.target != null && m.target === nextLevel?.level) m.endName = nextLevel.name
    nextRamp = m
  }
  let level = 0.61,
    label = '',
    ramp,
    hit,
    index = 0
  function advance(at) {
    if (!ramp) return
    const f = Math.min(1, Math.max(0, (at - ramp.at) / (ramp.until - ramp.at)))
    level = ramp.start + (ramp.end - ramp.start) * f
    if (f >= 1 - epsilon) {
      label = ramp.endName || ''
      ramp = null
    }
  }
  for (const n of notes) {
    while (index < marks.length && marks[index].at <= n.time + epsilon) {
      const m = marks[index++]
      advance(m.at)
      if (m.capture != null) snapshots.set(m.capture, { level, label, ramp, at: m.at })
      if (m.restore != null) {
        const saved = snapshots.get(m.restore)
        level = saved.level
        label = saved.label
        hit = null
        const delta = m.at - saved.at
        ramp = saved.ramp && {
          ...saved.ramp,
          at: saved.ramp.at + delta,
          until: saved.ramp.until + delta,
        }
      }
      if (m.level != null) {
        level = m.level
        label = after[m.name] ?? m.name ?? ''
        ramp = null
      }
      if (m.hit) hit = { ...m }
      if (m.ramp && m.until > m.at + epsilon) {
        if (m.niente) level = 0.06
        const target =
          (m.target - level) * m.ramp > 0
            ? m.target
            : Math.max(0.06, Math.min(0.91, level + 0.16 * m.ramp))
        ramp = {
          at: m.at,
          until: m.until,
          start: level,
          end: target,
          endName: target === m.target ? m.endName : null,
        }
        label = m.ramp > 0 ? 'cresc.' : 'dim.'
      }
    }
    advance(n.time)
    if (hit) hit.onset ??= n.time
    if (hit && n.time > hit.onset + epsilon) hit = null
    const local = n.local
    n.v = (n.explicit ?? local?.hit ?? local?.level ?? hit?.hit ?? level) * n.factor
    n.dynamic = local?.name || hit?.name || label
    delete n.time
    delete n.local
    delete n.explicit
    delete n.factor
  }
}

export function applyExpression(bars) {
  const parts = new Map()
  let offset = 0
  const boundaries = []
  for (const [index, bar] of bars.entries()) {
    if (bar.capture || bar.restore != null)
      boundaries.push({
        at: offset,
        capture: bar.capture ? index : undefined,
        restore: bar.restore,
      })

    for (const item of [...bar.marks, ...bar.notes]) {
      let part = parts.get(item.channel)
      if (!part) parts.set(item.channel, (part = { notes: [], marks: [], staffs: new Set() }))
      if (item.n != null) {
        item.time = offset + item.at
        part.notes.push(item)
        part.staffs.add(item.staff)
      } else
        part.marks.push({
          ...item,
          at: offset + item.at,
          barEnd: offset + bar.length,
          beats: bar.beats,
        })
    }
    offset += bar.length
  }
  for (const part of parts.values()) {
    part.notes.sort((a, b) => a.time - b.time)
    part.marks = boundaries.concat(part.marks)
    part.marks.sort((a, b) => byTime(a, b) || Number(!!a.ramp) - Number(!!b.ramp))
    for (const [i, m] of part.marks.entries()) {
      const prev = part.marks[i - 1]
      if (
        prev?.staff &&
        m.staff &&
        m.staff !== prev.staff &&
        prev.at === m.at &&
        ((prev.level != null && m.level != null) || (prev.ramp && m.ramp))
      )
        prev.independent = m.independent = true
    }
    const split = part.staffs.size === 2 && part.marks.some((m) => m.outer || m.independent)
    if (!split) perform(part.notes, part.marks)
    else
      for (const staff of part.staffs)
        perform(
          part.notes.filter((n) => n.staff === staff),
          part.marks
            .filter((m) => !(m.independent || m.outer) || m.staff === staff)
            .map((m) => ({ ...m })),
        )
  }
}
