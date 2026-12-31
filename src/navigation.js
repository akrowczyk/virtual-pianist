// Navigation is evaluated once, before scheduling sound or animating hands.
// All indexes below refer to written measures, even on later visits.
export class ImportError extends Error {}
const get = (element, name) => element?.getAttribute(name)?.trim() || ''
const elements = (element, name) => Array.from(element.getElementsByTagNameNS('*', name))

export function navigationText(text) {
  const words = text
    .toLowerCase()
    .replace(/[𝄉\ue045]/gu, ' ds ')
    .replace(/[𝄊\ue046]/gu, ' dc ')
    .replace(/[𝄋\ue047]/gu, ' segno ')
    .replace(/[𝄌\ue048\ue049]/gu, ' coda ')
    .replace(/[.\s,;:!()\-]+/g, '')
  const jump = words.match(
    /^(dc|dacapo|ds|dalsegno)(?:al|alla|to)?(fine|coda)?(conrep(?:lica|etizione)?|senzarep(?:lica|etizione)?)?$/,
  )
  if (jump)
    return {
      kind: /^(dc|dacapo)$/.test(jump[1]) ? 'dc' : 'ds',
      until: jump[2],
      repeats: jump[3]?.startsWith('con'),
    }
  if (/^(tocoda|alcoda|allacoda|gotocoda)$/.test(words)) return { kind: 'tocoda' }
  if (['fine', 'segno', 'coda'].includes(words)) return { kind: words }
  if (['%', '𝄎', '\ue500'].includes(words)) return { kind: 'simile' }
}

export function readNavigation(node, bar, channel) {
  const sound = node.localName === 'sound' ? node : elements(node, 'sound')[0]
  const only = get(sound, 'time-only').match(/\d+/g)?.map(Number)
  if (get(sound, 'forward-repeat') === 'yes') bar.forward = true
  const words = elements(node, 'words')
    .map((n) => n.textContent.trim())
    .join(' ')
  const glyphs = ['segno', 'coda'].filter((type) => elements(node, type).length)
  const printed = navigationText(words + ' ' + glyphs.join(' ')) || navigationText(words)
  const nav = bar.nav
  function record(kind, id = '', options = {}) {
    const prev = nav[kind] || {}
    if (id && prev.id && id !== prev.id) nav.conflict = true
    nav[kind] = {
      ...prev,
      id: id || prev.id || '',
      only: only || prev.only,
      until: options.until || prev.until,
      repeats: options.repeats ?? prev.repeats,
    }
  }
  for (const type of ['segno', 'coda', 'tocoda', 'fine', 'dacapo', 'dalsegno']) {
    const id = get(sound, type)
    if (id && id !== 'no') record({ dacapo: 'dc', dalsegno: 'ds' }[type] || type, id)
  }
  if (printed?.kind === 'simile') {
    bar.copies.push({
      channel,
      staff: Number(elements(node, 'staff')[0]?.textContent) || 0,
      count: 1,
    })
  } else if (printed && !(printed.kind === 'coda' && nav.tocoda)) record(printed.kind, '', printed)
  for (const type of glyphs) {
    if (type === 'coda' && (printed?.until === 'coda' || nav.tocoda)) continue
    if (type === 'segno' && printed?.kind === 'ds') continue
    record(type)
  }
}

export function readSimile(style, state) {
  const sign = elements(style, 'measure-repeat')[0]
  if (!sign) return
  const staff = Number(get(style, 'number'))
  if (get(sign, 'type') === 'stop') state.patterns.delete(staff)
  else state.patterns.set(staff, Number(sign.textContent.trim() || 1))
}

// Standard MusicXML includes the notes under a repeat symbol. Only
// supply an empty part/staff when a transcription omitted that content.
export function fillSimiles(bars, warn) {
  let total = 0
  for (const [i, bar] of bars.entries()) {
    for (const { channel, staff, count } of bar.copies) {
      const matches = (e) => e.channel === channel && (!staff || staff === e.staff)
      if (bar.notes.some(matches)) continue
      const from = bars[i - count]
      if (!Number.isInteger(count) || count < 1 || !from) {
        warn(i, 'Measure repeat has no preceding pattern.')
        continue
      }
      const expected = bar.length || bar.meter?.beats
      if (expected && Math.abs(expected - from.length) > 1e-6) {
        warn(i, 'Measure repeat does not fit the meter.')
        continue
      }
      for (const n of from.notes) if (matches(n)) bar.notes.push({ ...n })
      if (!bar.length) bar.length = from.length
    }
    total += bar.notes.length
    if (total > 40000) throw new ImportError('Try exporting one movement at a time.')
  }
}

function resolve(bars, warn) {
  const targets = { segno: [], coda: [] }
  const returns = []
  for (const [i, { nav }] of bars.entries()) {
    if (nav.conflict || (nav.dc && nav.ds)) {
      warn(i, 'Conflicting navigation directions. Check this measure.')
      nav.dc = nav.ds = nav.tocoda = null
      continue
    }
    for (const kind of ['segno', 'coda']) if (nav[kind]) targets[kind].push(i)
    if (nav.ds || nav.dc) returns.push(i)
  }
  function find(i, kind, sign) {
    const name = kind === 'segno' ? 'Segno' : 'Coda'
    const candidates = targets[kind].filter((j) => (kind === 'segno' ? j < i : j > i))
    const named = sign.id ? candidates.filter((j) => bars[j].nav[kind].id === sign.id) : candidates
    const matches = named.length ? named : candidates.filter((j) => !bars[j].nav[kind].id)
    if (matches.length === 1) return matches[0]
    warn(i, (matches.length ? 'Ambiguous ' : 'Missing ') + name + ' destination. Jump ignored.')
  }
  // A pair of unlabelled Coda signs can mark the exit and entry
  // when the score explicitly says al Coda.
  if (returns.length === 1 && targets.coda.length === 2 && !bars.some((b) => b.nav.tocoda)) {
    const [exit, entry] = targets.coda
    const back = bars[returns[0]].nav
    if (
      (back.dc || back.ds).until === 'coda' &&
      exit < returns[0] &&
      entry > returns[0] &&
      !bars[exit].nav.coda.id
    ) {
      bars[exit].nav.tocoda = bars[exit].nav.coda
      delete bars[exit].nav.coda
      targets.coda.shift()
    }
  }
  for (const [i, { nav }] of bars.entries()) {
    if (nav.tocoda) nav.tocoda.target = find(i, 'coda', nav.tocoda)
  }
  for (const i of returns) {
    const nav = bars[i].nav
    const jump = nav.ds || nav.dc
    const start = nav.dc ? 0 : find(i, 'segno', jump)
    if (start == null) continue
    const section = bars.slice(start, i + 1)
    if (!jump.until && section.some((b) => b.nav.tocoda) && !section.some((b) => b.nav.fine))
      jump.until = 'coda'
    if (jump.until === 'fine' && !section.some((b) => b.nav.fine)) {
      warn(i, 'Missing Fine on the return path. Jump ignored.')
      continue
    }
    if (jump.until === 'coda' && !section.some((b) => b.nav.tocoda?.target > i)) {
      warn(i, 'No complete To Coda and Coda pair on the return path. Jump ignored.')
      continue
    }
    jump.target = start
  }
  if (!returns.length)
    for (const i of targets.segno) warn(i, 'Segno found without a D.S. instruction.')
  if (!bars.some((b) => b.nav.tocoda))
    for (const i of targets.coda) warn(i, 'Coda found without a To Coda instruction.')
  return returns.length > 0
}

// Match the repeat signs before playback. Track each nested repeat
// independently so a skipped ending cannot consume an outer pass.
function repeats(bars, warn) {
  const stack = []
  let implicit = 0,
    ending,
    prior
  for (const [i, bar] of bars.entries()) {
    if (bar.forward) stack.push(i)
    if (bar.ending) {
      ending = bar.ending
      if (ending.includes(1)) prior = null
    } else if (!ending) prior = null
    if (!bar.backward) {
      if (bar.stop) ending = null
      continue
    }
    const count = ending
      ? ending.reduce((n, p) => Math.min(32, Math.max(n, p + 1)), bar.backward)
      : bar.backward
    // Several consecutive endings may each have a backward repeat.
    // They all belong to the same opening sign.
    if (ending && prior) {
      prior.end = i
      prior.count = Math.max(prior.count, count)
      bar.branch = prior.start
    } else {
      const start = stack.pop() ?? implicit
      const loop = { start, end: i, count, after: bar.afterJump }
      bars[start].loop = loop
      bar.branch = start
      prior = ending ? loop : null
    }
    ending = null
    if (!stack.length) implicit = i + 1
  }
  for (const i of stack) warn(i, 'Repeat start has no closing repeat sign.')
}

export function playbackOrder(bars, warn) {
  const hasReturn = resolve(bars, warn)
  repeats(bars, warn)
  const route = [],
    stack = [],
    visits = new Map(),
    taken = new Set()
  let returning = null,
    ending,
    pass = 1
  const exits = new Set()
  for (let i = 0, steps = 0; i < bars.length; ) {
    if (++steps > 30000) throw new ImportError('Too many measures or jumps to play this score.')
    const bar = bars[i],
      nav = bar.nav
    if (bar.loop && stack.at(-1)?.start !== i) {
      const loop = bar.loop
      const skip = returning && !(loop.after ?? returning.repeats)
      stack.push({ ...loop, pass: skip ? loop.count : 1 })
      pass = stack.at(-1).pass
    }
    if (bar.ending) ending = bar.ending
    const play = !ending || ending.includes(pass)
    if (bar.stop) ending = null
    const visit = (visits.get(i) || 0) + 1
    const active = (sign, defaultPass) =>
      sign && (sign.only ? sign.only.includes(visit) : defaultPass)
    if (play) {
      visits.set(i, visit)
      route.push(i)
      if (active(nav.fine, returning ? returning.until !== 'coda' : !hasReturn)) {
        returning = null
        break
      }
      const to = nav.tocoda
      if (
        to?.target != null &&
        active(to, returning ? returning.until !== 'fine' : !hasReturn && visit === 2)
      ) {
        exits.add(i)
        i = to.target
        stack.length = 0
        returning = ending = null
        pass = 1
        continue
      }
    }
    const loop = stack.at(-1)
    if (loop && bar.branch === loop.start) {
      ending = null
      if (play && loop.pass < loop.count) {
        pass = ++loop.pass
        i = loop.start
        continue
      }
      if (loop.end === i) {
        stack.pop()
        pass = loop.pass
      }
    }
    const back = nav.dc || nav.ds
    if (play && back?.target != null && active(back, !taken.has(i))) {
      taken.add(i)
      returning = back
      i = back.target
      stack.length = 0
      ending = null
      // A Segno may be inside a repeated section. Enter on its
      // last pass unless the score requests another repeat.
      pass = 1
      for (let j = 0; j < i; j++) {
        const region = bars[j].loop
        if (!region || region.end < i) continue
        pass = (region.after ?? returning.repeats) ? 1 : region.count
        stack.push({ ...region, pass })
      }
      continue
    }
    if (!ending && !bar.backward && stack.length) pass = stack.at(-1).pass
    i++
  }
  if (returning?.until)
    warn(
      route.at(-1),
      'The return did not reach ' + (returning.until === 'fine' ? 'Fine.' : 'To Coda.'),
    )
  for (const [i, bar] of bars.entries()) {
    if (bar.nav.tocoda?.target != null && !exits.has(i))
      warn(i, 'To Coda has no return or second pass. Jump ignored.')
  }
  return route
}
