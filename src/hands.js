import mesh from './hand.json' with { type: 'json' }
import { black, handSpan } from './score.js'
const clamp = (x) => Math.max(0, Math.min(1, x))
const smooth = (x) => clamp(x) ** 2 * (3 - 2 * clamp(x))
const lerp = (a, b, x) => a + (b - a) * x
const reach = [-2.42, -1.21, -0.13, 0.864, 1.786]
const palm = mesh.bind.map((f) => f[0][0])
const height = [0.555, 1.91, 2.18, 1.78, 1.16]
const radii = [0.403, 0.335, 0.342, 0.316, 0.269]
const choreography = new WeakMap()
const contactTime = 0.038
// Lower bound in the time-sorted score or its wrist path.
function lowerBound(events, t) {
  let lo = 0,
    hi = events.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (events[mid].at < t) lo = mid + 1
    else hi = mid
  }
  return lo
}

function otherThumbNear(events, e) {
  for (
    let i = lowerBound(events, e.at - 0.3);
    i < events.length && events[i].at < e.at + 0.3;
    i++
  ) {
    if (events[i].hand === 1 && events[i].n === e.n) return true
  }
  return false
}

// Find a low-travel sequence of fingerings through all onsets in one hand.
// Work in mirrored coordinates so the thumb is always on the left.
function fingering(piece, hand) {
  const dir = hand ? 1 : -1,
    groups = []
  for (const e of piece.events.filter((e) => e.hand === hand)) {
    if (!groups.length || (!e.holdBass && e.at - groups.at(-1).at > 0.02))
      groups.push({ at: e.at, notes: [] })
    groups.at(-1).notes.push(e)
  }
  // Each state stores the least costly path leading to this fingering.
  // Prefer a stable wrist, and avoid sliding the same finger between keys.
  let states = []
  for (const g of groups) {
    const notes = g.notes.sort((a, b) => dir * (a.x - b.x))
    // A many-part score can demand more than five fingers or an
    // impossible span. Simplify the pose only, leaving every strike audible.
    if (piece.imported) {
      while (notes.length > 5 || Math.abs(notes.at(-1).x - notes[0].x) > handSpan) {
        notes.splice(notes.length > 5 ? Math.floor(notes.length / 2) : 0, 1)
        piece.approximate = true
      }
    }
    // Estimate where the other wrist needs room, including the few
    // milliseconds of stagger between hands in expressive playback.
    g.over = notes.some((e) => e.over)
    let boundary = -Infinity
    if (piece.imported && !g.over) {
      const events = piece.events
      for (
        let i = lowerBound(events, g.at - 0.32);
        i < events.length && events[i].at < g.at + 0.32;
        i++
      ) {
        const other = events[i]
        if (other.hand !== hand && !other.over) {
          const gap = Math.abs(other.at - g.at)
          const room = 2.55 - 5 * smooth((gap - 0.15) / 0.17)
          boundary = Math.max(boundary, ((other.x + notes[0].x) * dir) / 2 + room)
        }
      }
    }
    const options = []
    // Enumerate ordered assignments, preserving finger order within a
    // chord and reserving the outside fingers for wide intervals.
    function assign(fingers, start) {
      const j = fingers.length
      if (j === notes.length) return options.push(fingers)
      for (let f = start; f <= 5 - (notes.length - j); f++) {
        if (j) {
          const width = dir * (notes[j].x - notes[0].x)
          if (width >= 4 && j === notes.length - 1 && (fingers[0] !== 0 || f !== 4)) continue
          // Adjacent black and white pads can be closer in X because
          // they land at different depths. Keep adjacent fingers together.
          const gap = Math.abs(notes[j].x - notes[j - 1].x)
          if (piece.imported && gap < 0.7) {
            if (f !== fingers[j - 1] + 1) continue
          } else if (width < (f - fingers[0]) * 0.64) continue
        }
        assign([...fingers, f], f + 1)
      }
    }
    assign([], 0)
    if (!options.length && piece.imported) {
      // Include closely spaced white/black combinations.
      options.push(notes.map((_, i) => Math.round((i * 4) / Math.max(1, notes.length - 1))))
    }
    if (!options.length) throw new Error('Unplayable chord at ' + g.at)
    states = options.map((fingers) => {
      let x = notes.reduce((sum, n, j) => sum + dir * n.x - reach[fingers[j]], 0) / notes.length
      const width = (notes.at(-1).x - notes[0].x) * dir
      if (width > 4) x = notes[0].x * dir + 2.42 + (width - 4.2) * 0.625
      if (fingers[0] === 0 && black(notes[0].n)) x -= 0.39
      let cost = notes.reduce((sum, n, j) => {
        const finger = fingers[j]
        const extension = Math.abs(dir * n.x - x - reach[finger])
        return (
          sum +
          0.148 * Math.abs(finger - 2) +
          extension ** 2 * 5 +
          (black(n.n) && (finger === 0 || finger === 4) ? 50 : 0)
        )
      }, 0)
      if (g.over) cost += 4 * (fingers.reduce((s, f) => s + f, 0) / fingers.length - 2) ** 2
      cost += 48 * Math.max(0, boundary - x) ** 2
      // Leave space for the opposite thumb in the common register.
      const separation = piece.imported ? 0.012 : piece.composer ? 0.065 : 1.18
      cost += separation * Math.max(0, (hand ? 27 : -22) - x) ** 2
      let prior,
        minimum = Infinity
      for (const prev of states) {
        const travel = Math.abs(prev.x - x)
        const dt = Math.max(0.23, g.at - prev.g.at)
        let score = prev.cost + (0.23 / dt) * travel ** 1.72
        for (const [j, n] of notes.entries())
          for (const [k, last] of prev.g.notes.entries()) {
            const delta = (n.x - last.x) * dir
            const change = fingers[j] - prev.fingers[k]
            if (delta !== 0 && change === 0) score += 1.7
            if (delta === 0 && change !== 0) score += 0.66
            if (delta * change < 0) score += 2.3
          }
        if (score < minimum) {
          minimum = score
          prior = prev
        }
      }
      return { g, fingers, x, cost: cost + (prior ? minimum : 0), prior }
    })
  }
  for (let state = states.sort((a, b) => a.cost - b.cost)[0]; state; state = state.prior) {
    const { g, x, fingers } = state,
      sorted = g.notes
    sorted.forEach((e, j) => (e.finger = fingers[j]))
    g.x = x
    g.y =
      (sorted.some((e) => black(e.n)) ? 0.69 : 0) + (sorted.some((e) => e.finger === 0) ? 0.44 : 0)
    // When both hands alternate on a white key, put the left hand
    // farther up the key to let the right thumb pass in front.
    g.shared = !hand && sorted.some((e) => !black(e.n) && otherThumbNear(piece.events, e))
    // Interpolate relative poses to avoid stretching during leaps.
    g.targets = reach.map((x, f) => {
      const active = sorted.find((e) => e.finger === f)
      const sharp = active && black(active.n)
      const flex = Math.sin(g.at * 3.1 + f * 1.5)
      return {
        x: active ? active.x * dir - g.x : x * (f === 0 ? 0.91 : 0.832) + flex * 0.118,
        y: sharp ? 3.1 : height[f] + (active ? -0.055 : -0.09 + flex * 0.206),
        active: active ? 1 : 0,
        z: sharp ? 1 : 0,
      }
    })
  }
  // Retain some of the preceding chord shape as the next note approaches.
  // Relax the three middle fingers together instead of fanning them apart.
  for (const [i, g] of groups.entries()) {
    const prev = groups[i - 1] || g,
      next = groups[i + 1] || g
    // A stronger attack starts higher and closes the last gap faster.
    g.weight = smooth((Math.max(...g.notes.map((e) => e.v)) - 0.28) / 0.6)
    g.attack = Math.min(0.112 - 0.036 * g.weight, prev === g ? Infinity : (g.at - prev.at) * 0.63)
    const interval = next.at - g.at
    g.lastOnset = Math.max(...g.notes.map((e) => e.at))
    const glide = Math.min(0.303 + Math.abs(next.x - g.x) * 0.029, interval * 0.842)
    g.release =
      next === g ? Infinity : Math.max(0.026, interval - glide, Math.min(0.16, interval * 0.54))
    const finger = g.notes[0].finger
    const reachLimit = finger === 4 ? 0.103 : finger === 0 ? 0.14 : 0.42
    const shift = Math.max(-reachLimit, Math.min(reachLimit, 0.24 * (prev.x + next.x - 2 * g.x)))
    // Set the wrist under the outer notes before bending the fingers.
    // On octaves let the opposing thumb take more of the stretch.
    const outer = g.targets[4]
    const width = Math.abs(g.notes[0].x - g.notes.at(-1).x)
    g.open = outer.active * smooth((width - 3.5) / 2.9)
    const move = outer.active ? Math.max(shift, outer.x - (2.06 + 0.37 * g.open)) : shift
    g.center = g.x + move
    g.lift =
      0.13 * prev.y + 0.64 * g.y + 0.14 * next.y + (g.notes.some((e) => black(e.n)) ? 0.29 : 0)
    // Move into the keyboard on a wide stretch, especially when a
    // thumb needs to clear the front edge of a raised key.
    if (g.targets[0].active) {
      g.lift += g.targets[0].z ? 0.98 + 1.65 * g.open : Math.max(0, width - 4.5) * 0.458
    }
    if (g.shared) g.lift += 1.05
    if (
      !g.targets[0].z &&
      !g.shared &&
      width < 4 &&
      g.targets.some((p, i) => i > 0 && i < 4 && p.active && !p.z)
    )
      g.lift -= 0.115
    let focus = 0
    for (const [f, target] of g.targets.entries()) {
      if (target.active) {
        target.x -= move
        focus += (target.x - palm[f]) * 0.3
      }
    }
    for (const [f, target] of g.targets.entries()) {
      if (!target.active)
        target.x =
          [-2.12, -1.24, -0.31, 0.492, 1.32][f] + 0.084 * Math.sin(g.at * 2.3 + f) + focus * 0.57
    }
    // Keep a small amount of space for a neighbouring finger on close chords.
    for (let i = 1; i < 5; i++)
      if (!g.targets[i].active)
        g.targets[i].x = Math.max(g.targets[i].x, g.targets[i - 1].x + 0.739)
    for (let i = 3; i >= 0; i--)
      if (!g.targets[i].active)
        g.targets[i].x = Math.min(g.targets[i].x, g.targets[i + 1].x - 0.739)
  }
  // A monotone cubic through neighbouring wrist locations carries
  // momentum through a scale, but comes to rest at a change of direction.
  for (let i = 0; i < groups.length; i++) {
    const a = groups[i - 1],
      b = groups[i],
      c = groups[i + 1]
    b.velocity = 0
    if (
      !a ||
      !c ||
      a.over !== b.over ||
      c.over !== b.over ||
      b.at - a.at > 0.62 ||
      c.at - b.at > 0.62 ||
      b.notes.length > 1
    )
      continue
    const u = (b.center - a.center) / (b.at - a.at),
      v = (c.center - b.center) / (c.at - b.at)
    if (u * v > 0) b.velocity = (2 * u * v) / (u + v)
  }
  return groups
}
// Solve the three phalanges together. The middle joint flexes more than the
// distal one. Rotate the resulting arc into the plane of the fingertip.
const length = [0, 3.23, 3.52, 3.29, 2.67]
function chain(out, f, start, tip, press) {
  const [x, y, z] = start,
    [tx, ty, tz] = tip
  const dx = tx - x,
    dy = ty - y,
    dz = tz - z
  const h = Math.hypot(dx, dy),
    d = Math.hypot(h, dz)
  const r = radii[f]
  const add = (x, y, z, scale) => out.push(x, y, z, r * scale)
  if (f === 0) {
    // The thumb opposes the other fingers, sweeping out from the wrist.
    add(x, y, z, 1.43)
    add(lerp(x, tx, 0.43) - 0.319, lerp(y, ty, 0.318), lerp(z, tz, 0.4) + 0.214, 1.025)
    add(lerp(x, tx, 0.817) - 0.159, lerp(y, ty, 0.738), lerp(z, tz, 0.69) + 0.111, 0.84)
    add(tx, ty, tz, 0.773)
    return
  }
  const L = length[f],
    A = 0.415 * L,
    B = 0.314 * L,
    C = 0.271 * L
  const ratio = 0.49 - press * 0.085
  // The squared chord is monotone over the physiological range.
  let low = 0.01,
    high = 1.64
  for (let k = 0; k < 11; k++) {
    const q = (low + high) * 0.5
    const chord =
      A * A +
      B * B +
      C * C +
      2 * (A * B * Math.cos(q) + B * C * Math.cos(q * ratio) + A * C * Math.cos(q * (1 + ratio)))
    if (chord > d * d) low = q
    else high = q
  }
  const bend = (low + high) * 0.5
  const reach = A + B * Math.cos(bend) + C * Math.cos(bend * (1 + ratio))
  const drop = B * Math.sin(bend) + C * Math.sin(bend * (1 + ratio))
  const a = Math.atan2(dz, h) + Math.atan2(drop, reach)
  const scale = d / Math.hypot(reach, drop)
  const kx = dx / Math.max(1e-6, h),
    ky = dy / Math.max(1e-6, h)
  const arc =
    f === 4 ? 0.023 : (f - 2.2) * 0.037 - 0.014 + (0.043 - 0.028 * press) * (f > 2 ? 1 : -1)
  add(x, y, z, 1.16)
  let along = A * Math.cos(a) * scale,
    up = A * Math.sin(a) * scale
  add(x + along * kx + arc, y + along * ky, z + up, 0.983)
  along += B * Math.cos(a - bend) * scale
  up += B * Math.sin(a - bend) * scale
  add(x + along * kx + arc * 0.77, y + along * ky, z + up, 0.845)
  add(tx, ty, tz, 0.774)
}
export function pose(piece, hand, t, origin, depth) {
  if (!choreography.has(piece)) choreography.set(piece, [fingering(piece, 0), fingering(piece, 1)])
  const groups = choreography.get(piece)[hand],
    dir = hand ? 1 : -1
  if (!groups.length) return null
  const i = lowerBound(groups, t + 1e-9)
  const prev = groups[Math.max(0, i - 1)],
    next = groups[Math.min(i, groups.length - 1)]
  const span = next.at - prev.at
  const travel = next.center - prev.center
  // Keep contact through the first displayed frame, even at 30 fps.
  // Reserve enough time for the wrist to move on very short ornaments.
  const settle = Math.min(contactTime + (prev.lastOnset - prev.at), span * 0.58)
  const move = Math.min(
    span - settle,
    prev.velocity || next.velocity
      ? span
      : Math.min(0.303 + Math.abs(travel) * 0.029, span * 0.842),
  )
  const phase = clamp((t - next.at + move) / Math.max(0.01, move))
  const s = smooth(phase)
  // Pick up the whole hand before the wrists meet. Maintain clearance
  // through the middle of the leap and land before the next attack.
  const across = lerp(+prev.over, +next.over, s)
  const air = prev.over === next.over ? 0 : smooth(phase / 0.32) * smooth((1 - phase) / 0.32)
  const tangent = phase * (1 - phase) * move * (prev.velocity * (1 - phase) - next.velocity * phase)
  const cx = lerp(prev.center, next.center, s) + tangent
  const leap = Math.sin(phase * Math.PI) ** 2
  const lead = Math.min(1, Math.abs(travel) / 3) * leap
  // Aim from each elbow toward the playing position. On a leap the
  // hand turns in advance of the arm and rolls onto the striking finger.
  const angleFor = (g) =>
    (1 - g.open * 0.98) *
    (Math.atan((g.center - (hand ? 31 : -18.2)) * 0.03) + 0.019 * (g.notes[0].finger - 2))
  const yaw = Math.min(
    0.43,
    Math.max(-0.43, lerp(angleFor(prev), angleFor(next), s) + 0.044 * lead * Math.sign(travel)),
  )
  const co = Math.cos(yaw),
    si = Math.sin(yaw)
  const roll =
    lerp(prev.notes[0].finger, next.notes[0].finger, s) * 0.032 - 0.046 + 0.03 * Math.sin(t * 2.3)
  const offset = (cx - si * 1.62) * dir - origin
  const thumbPress = lerp(prev.targets[0].active, next.targets[0].active, s)
  const deepChord = lerp(prev.targets[0].z, next.targets[0].z, s)
  const outside = lerp(prev.targets[4].active, next.targets[4].active, s)
  const open = lerp(prev.open, next.open, s)
  const by =
    -0.603 +
    (piece.composer || piece.imported ? 0.165 : 0) * thumbPress +
    lerp(prev.lift, next.lift, s) -
    0.47 * open -
    1.49 * si * thumbPress +
    Math.max(0, 1.3 * si + 0.048) * outside -
    0.125 * outside * thumbPress +
    0.071 * Math.sin(2.83 * t + hand)
  // Let the wrist absorb the strike, then rebound in preparation for
  // the next one. This motion follows the score even when seeking.
  const weight = lerp(prev.weight, next.weight, s)
  const rebound = (0.035 + 0.088 * weight) * leap - 0.052 * weight
  const bz =
    1.54 + rebound - 0.13 * open + 0.054 * Math.cos(3 * t + hand) + 0.138 * lead + 0.039 * leap
  const world = (x, y) => [offset + (co * x + si * y) * dir, by + co * y - si * x]
  const joints = [],
    shadow = [world(0, -1.2)],
    targets = []
  for (let f = 0; f < 5; f++) {
    const a = prev.targets[f],
      b = next.targets[f]
    const accent = lerp(a.active, b.active, s)
    const sharp = lerp(a.z, b.z, s)
    let down = 0,
      pin = 0,
      anchor = 0
    for (const g of [prev, next]) {
      const e = g.notes.find((v) => v.finger === f)
      if (!e) continue
      const dt = t - e.at
      const end = Math.min(e.dur, Math.max(0.026, g.release - (e.at - g.at)))
      const press =
        smooth((dt + g.attack) / g.attack) *
        smooth((end + 0.062 - dt) / Math.min(0.09, end + 0.062 - contactTime))
      if (press > down) {
        down = press
        // Keep the contacting pad on its key while the wrist begins to
        // travel. Release earlier across large intervals.
        pin = press * smooth((0.16 - Math.abs(dt)) / 0.091)
        anchor = e.x * dir - cx
      }
    }
    down *= smooth(accent * 1.4) * (1 - air)
    const rest = 1 - accent
    const strikeY =
      Math.min(lerp(a.y, b.y, s), depth * 0.31) +
      sharp * Math.max(0, depth * 0.36 + 0.55 - depth * 0.31) -
      0.045 * down
    const freeY =
      by -
      0.3 * deepChord +
      [0.27, 2.36, 2.721, 2.22, 1.47][f] -
      si * lerp(a.x, b.x, s) +
      0.147 * Math.sin(3.1 * t + f + hand) +
      0.067 * Math.sin(t * 5.1 + f * 2.1)
    const dx = palm[f],
      dy = mesh.bind[f][0][1]
    const z = bz + mesh.bind[f][0][2] - dx * roll
    const lateral = lerp(a.x, b.x, s) - 0.62 * tangent
    const horizontal = lateral + pin * Math.max(-0.4, Math.min(0.4, anchor - lateral)) + si * 1.62
    // The pad can land anywhere along the key. Adjust that depth on large
    // reaches so the finger can retain its natural arch.
    const spread = horizontal - (dx * co + dy * si)
    const drop = z - radii[f] * 0.78 + 0.093
    const spanLimit = [3.82, 3.09, 3.32, 3.11, 2.435][f]
    const projected =
      by + dy * co - dx * si + Math.sqrt(Math.max(0.01, spanLimit ** 2 - spread ** 2 - drop ** 2))
    const contact = f === 4 ? projected : Math.min(projected, strikeY)
    const contactY = lerp(
      Math.min(depth * 0.319, Math.max(0.35, contact)),
      depth * 0.36 + (f === 0 ? 0.145 : 0.51),
      sharp,
    )
    // When the thumb plays a black key, the longer fingers need to play
    // farther up the white surfaces between neighbouring black keys.
    const inset = f
      ? deepChord * (1 - sharp) * Math.min(1.86, Math.max(0, projected - contactY))
      : 0
    const shared = f === 0 ? lerp(+prev.shared, +next.shared, s) : 0
    let ty = lerp(freeY, contactY + inset + shared * 1.08, accent)
    let wx = horizontal + rest * si * (ty - by - 1.62) * (1 - pin)
    const tz =
      sharp * 0.635 +
      rest * 0.63 * smooth((ty - depth * 0.323) / 0.39) +
      radii[f] * 0.78 +
      (0.305 + 0.134 * weight + 0.067 * Math.sin(t * 3.75 + f * 1.52) + 0.22 * lead) * (1 - down) -
      0.093 * down
    // Project the target into a forward-facing reach envelope BEFORE
    // solving the phalanges. An idle fingertip must never fold back
    // through the knuckle as the wrist rises for a neighbouring black key.
    const baseX = dx * co + dy * si
    const baseY = by + dy * co - dx * si
    const dz2 = (tz - z) ** 2
    targets.push({ wx, ty, tz, dx, dy, z, baseX, baseY, dz2, down, pin })
  }
  // Separate neighbouring pads while the hand opens. Preserve planted
  // fingertips and let free fingers move out of their way.
  for (let pass = 0; pass < 3; pass++) {
    for (let f = 1; f < 5; f++) {
      const left = targets[f - 1],
        right = targets[f]
      const depthGap = (right.ty - left.ty) ** 2 + (right.tz - left.tz) ** 2
      const distance = Math.sqrt(Math.max(0.12, 0.69 ** 2 - depthGap))
      const overlap = distance - (right.wx - left.wx)
      const a = (1 - left.pin) ** 2,
        b = (1 - right.pin) ** 2
      if (overlap > 0 && a + b > 1e-5) {
        left.wx -= (overlap * a) / (a + b)
        right.wx += (overlap * b) / (a + b)
      }
    }
  }
  for (const [f, goal] of targets.entries()) {
    let { wx, ty } = goal
    const { dx, dy, z, tz, baseX, baseY, dz2, down } = goal
    const maxReach = f ? length[f] * 1.012 : 4.37
    const minReach = f ? length[f] * 0.63 : 2.76
    const advance = [1.65, 1.49, 1.66, 1.51, 0.77][f]
    const maxSide = Math.sqrt(Math.max(0.01, maxReach ** 2 - dz2 - advance ** 2))
    wx = baseX + Math.min(maxSide, Math.max(-maxSide, wx - baseX))
    if (f === 4) {
      // Bound pinky abduction in the palm frame. Advance the pad first,
      // relaxing lateral extension only if it would exceed full reach.
      const angle = yaw + 0.61
      const radius = Math.sqrt(Math.max(0, maxReach ** 2 - dz2))
      wx =
        baseX +
        Math.max(radius * Math.sin(yaw - 0.26), Math.min(radius * Math.sin(angle), wx - baseX))
      const side = wx - baseX
      const required =
        side >= 0 ? side / Math.tan(angle) : side / Math.tan(Math.min(-0.01, yaw - 0.26))
      ty = Math.max(ty, baseY + required)
    }
    const perp2 = (wx - baseX) ** 2 + dz2
    const near = baseY + Math.sqrt(Math.max(advance ** 2, minReach ** 2 - perp2))
    const far = baseY + Math.sqrt(Math.max(0.01, maxReach ** 2 - perp2))
    ty = Math.min(far, Math.max(near, ty))
    const wy = ty - by
    const tx = wx * co - wy * si,
      localY = wy * co + wx * si
    chain(joints, f, [dx, dy, z], [tx, localY, tz], down)
    const pt = world(tx, localY)
    const k = f * 16
    shadow.push([...pt, tz, ...world(joints[k + 4], joints[k + 5]), down])
  }
  const distance = Math.min(
    Math.max(0, prev.at - t, t - prev.lastOnset),
    Math.max(0, next.at - t, t - next.lastOnset),
  )
  // Translate the rig after solving the fingers so the lift doesn't
  // stretch the phalanges. Pull the moving wrist toward the player.
  const rise = 3.1 * air,
    retreat = 0.8 * air
  if (air) {
    for (let j = 2; j < joints.length; j += 4) joints[j] += rise
    for (const pt of shadow) {
      pt[1] -= retreat
      if (pt.length > 2) {
        pt[2] += rise
        pt[4] -= retreat
      }
    }
  }
  return {
    dir,
    offset,
    by: by - retreat,
    bz: bz + rise,
    joints,
    shadow,
    co,
    si,
    roll,
    distance,
    across,
    air,
  }
}

// Solve clearance in score time. A hand with time to spare can move
// aside before a run and stay there until the other hand is past.
// Sampling in overlapping blocks makes seeking independent of frame rate.
const paths = new WeakMap()
const rate = 40
const passes = 20
const block = 40
function onKeyboard(pair) {
  return 1 - Math.max(...pair.map((p) => Math.max(p.air, smooth(p.across / 0.12))))
}
function planBlock(piece, start, depth) {
  const padding = passes + 1
  const count = block + 2 * padding + 1
  const frames = []
  for (let i = 0; i < count; i++) {
    const t = (start + i - padding) / rate
    const pair = [0, 1].map((h) => pose(piece, h, t, 0, depth))
    const [left, right] = pair
    const ground = onKeyboard(pair)
    // Thumbs can alternate on the same key at different depths.
    // Do not rock both wrists sideways if the pads already clear.
    const a = left.shadow[1],
      b = right.shadow[1]
    const thumbGap = 0.9 * (1 - smooth((Math.hypot(a[1] - b[1], a[2] - b[2]) - 0.32) / 0.72))
    const required = ground * Math.max(5.05 - (right.offset - left.offset), a[0] + thumbGap - b[0])
    const free = pair.map((p) => smooth((p.distance - contactTime) / 0.24))
    frames.push({ free, required, ground, x: pair.map((p) => p.offset * p.dir) })
  }
  if (!frames.some((f) => f.required > -2 && f.ground)) return null
  // Constrained smoothing of the wrist path. Each pass propagates a
  // clearance requirement one sample in both directions. The padding
  // is wider than this support, so adjacent blocks agree at the seam.
  let offsets = frames.map(() => [0, 0]),
    next = frames.map(() => [0, 0])
  for (let pass = 0; pass < passes; pass++) {
    for (let i = 1; i < count - 1; i++) {
      const { free, x, required, ground } = frames[i]
      const q = next[i]
      for (let h = 0; h < 2; h++) {
        const curvature = frames[i - 1].x[h] + frames[i + 1].x[h] - 2 * x[h]
        const mean = (offsets[i - 1][h] + offsets[i + 1][h] + curvature) * 0.5
        q[h] =
          ground *
          smooth((required + 2) / 2) *
          Math.max(0, (mean * 0.7 + offsets[i][h] * 0.3) * 0.986 * Math.min(1, free[h] * 3.6))
      }
      const weights = free[0] ** 2 + free[1] ** 2
      const deficit = Math.max(0, required - q[0] - q[1])
      for (let h = 0; h < 2; h++) q[h] += (deficit * free[h] ** 2) / Math.max(0.02, weights)
    }
    const swap = offsets
    offsets = next
    next = swap
  }
  return offsets.slice(padding - 1, padding + block + 2)
}
function clearance(piece, time, depth) {
  let cache = paths.get(piece)
  if (!cache || cache.depth !== depth) {
    cache = { depth, blocks: new Map() }
    paths.set(piece, cache)
  }
  const sample = time * rate,
    start = Math.floor(sample / block) * block
  let points = cache.blocks.get(start)
  if (points === undefined) {
    points = planBlock(piece, start, depth)
    if (cache.blocks.size >= 12) cache.blocks.delete(cache.blocks.keys().next().value)
    cache.blocks.set(start, points)
  }
  if (!points) return [0, 0]
  const i = Math.floor(sample) - start + 1,
    u = sample - Math.floor(sample)
  return [0, 1].map((h) => {
    const a = points[i - 1][h],
      b = points[i][h],
      c = points[i + 1][h],
      d = points[i + 2][h]
    return Math.max(0, lerp(b, c, smooth(u)) + u * (1 - u) * lerp(c - a, d - b, u) * 0.5)
  })
}
export function handPoses(piece, time, origin, depth) {
  const poses = [0, 1].map((hand) => pose(piece, hand, time, origin, depth))
  if (!piece.imported || !poses[0] || !poses[1]) return poses
  const shifts = clearance(piece, time, depth)
  const ground = onKeyboard(poses)
  poses.forEach((p, h) => {
    const shift = p.dir * shifts[h] * ground * smooth((p.distance - contactTime) / 0.044)
    p.offset += shift
    for (const point of p.shadow) {
      point[0] += shift
      if (point.length > 3) point[3] += shift
    }
  })
  return poses
}
// Skin the fingertip chains from the bind pose. Apply a minimal-twist
// rotation around each joint, then blend by the anatomical weights.
const point = new Float32Array(mesh.points),
  bones = new Uint8Array(mesh.order)
const indices = new Uint16Array(mesh.tri),
  weights = new Float32Array(mesh.weight)
const palette = new Float32Array(16 * 12)
const posed = new Float32Array(point.length),
  normals = new Float32Array(point.length)
const colors = new Uint8Array(mesh.colors)
function rig({ joints: j, bz, roll }) {
  const m = palette
  const cr = Math.cos(roll),
    sr = Math.sin(roll)
  m.set([cr, 0, sr, 0, 0, 1, 0, 0, -sr, 0, cr, bz])
  for (let f = 0; f < 5; f++) {
    for (let k = 0; k < 3; k++) {
      const a = mesh.bind[f][k],
        b = mesh.bind[f][k + 1]
      const ax = b[0] - a[0],
        ay = b[1] - a[1],
        az = b[2] - a[2]
      const h = 4 * (f * 4 + k)
      const bx = j[h + 4] - j[h],
        by = j[h + 5] - j[h + 1],
        bz = j[h + 6] - j[h + 2]
      const l = ax * ax + ay * ay + az * az
      const norm = 1 / Math.sqrt(l * (bx * bx + by * by + bz * bz))
      const x = (ay * bz - az * by) * norm,
        y = (az * bx - ax * bz) * norm,
        z = (ax * by - ay * bx) * norm
      const inv = 1 / (1 + (ax * bx + ay * by + az * bz) * norm)
      const stretch = 1 / l - norm
      const o = 12 * (1 + 3 * f + k)
      // Preserve length along the bone while tapering the pad.
      const width = f === 0 ? 0.984 : k === 0 ? 0.927 : 0.9
      m[o] = 1 - (y * y + z * z) * inv + stretch * ax * bx
      m[o + 1] = x * y * inv - z + stretch * ay * bx
      m[o + 2] = x * z * inv + y + stretch * az * bx
      m[o + 4] = y * x * inv + z + stretch * ax * by
      m[o + 5] = 1 - (x * x + z * z) * inv + stretch * ay * by
      m[o + 6] = y * z * inv - x + stretch * az * by
      m[o + 8] = x * z * inv - y + stretch * ax * bz
      m[o + 9] = y * z * inv + x + stretch * ay * bz
      m[o + 10] = 1 - (x * x + y * y) * inv + stretch * az * bz
      for (let i = 0; i < 3; i++) {
        const u = o + i * 4
        const delta = ((j[h + 4 + i] - j[h + i]) * (1 - width)) / l
        m[u] = width * m[u] + ax * delta
        m[u + 1] = width * m[u + 1] + ay * delta
        m[u + 2] = width * m[u + 2] + az * delta
      }
      if (f === 0) {
        // Turn the thumb's nail outwards along the opposed joint axis.
        const len = Math.hypot(bx, by, bz),
          u = bx / len,
          v = by / len,
          w = bz / len
        const angle = [0.092, 0.41, 0.69][k],
          cs = Math.cos(angle),
          sn = Math.sin(angle)
        for (let i = o; i < o + 3; i++) {
          const X = m[i],
            Y = m[i + 4],
            Z = m[i + 8],
            dp = (u * X + v * Y + w * Z) * (1 - cs)
          m[i] = cs * X + sn * (v * Z - w * Y) + u * dp
          m[i + 4] = cs * Y + sn * (w * X - u * Z) + v * dp
          m[i + 8] = cs * Z + sn * (u * Y - v * X) + w * dp
        }
      }
      for (let d = 0; d < 3; d++) {
        const l = o + 4 * d
        m[l + 3] = j[h + d] - m[l] * a[0] - m[l + 1] * a[1] - m[l + 2] * a[2]
      }
    }
  }
}
function deform(hand) {
  rig(hand)
  const m = palette,
    v = posed,
    n = normals
  for (let i = 0, b = 0; i < point.length; i += 3, b += 4) {
    const x = point[i],
      y = point[i + 1],
      z = point[i + 2]
    let X = 0,
      Y = 0,
      Z = 0
    for (let k = b; k < b + 4; k++) {
      const w = weights[k]
      if (!w) break
      const a = bones[k] * 12
      X += w * (x * m[a] + y * m[a + 1] + z * m[a + 2] + m[a + 3])
      Y += w * (x * m[a + 4] + y * m[a + 5] + z * m[a + 6] + m[a + 7])
      Z += w * (x * m[a + 8] + y * m[a + 9] + z * m[a + 10] + m[a + 11])
    }
    // A small amount of soft-tissue shaping around the bind-pose
    // centreline preserves the changing width of the finger at each joint.
    const arm = smooth((-y - 3.4) / 2.9)
    // The elbow stays on its own side when reaching over the other arm.
    const cross = hand.across * Math.max(0, -y - 3.15)
    Z += arm * 0.26 + hand.across * smooth((-y - 2) / 2) * 2.3 * (1 - hand.air)
    const cuff = smooth((-y - 3.46) / 0.27)
    v[i] = X * (1 + cuff * 0.22) + Math.max(0, -y - 4) * hand.si * 0.29 + cross * 1.4
    v[i + 1] = Y + Math.min(0, y + 5.5) * 4.4
    v[i + 2] = Z + cuff * 0.17
  }
  // Recompute area-weighted normals after bending, including the folds
  // between fingers and the wrist. The two hands share one mesh.
  n.fill(0)
  for (let i = 0; i < indices.length; i += 3) {
    const a = 3 * indices[i],
      b = 3 * indices[i + 1],
      c = 3 * indices[i + 2]
    const x = v[b] - v[a],
      y = v[b + 1] - v[a + 1],
      z = v[b + 2] - v[a + 2]
    const dx = v[c] - v[a],
      dy = v[c + 1] - v[a + 1],
      dz = v[c + 2] - v[a + 2]
    const nx = y * dz - z * dy,
      ny = z * dx - x * dz,
      nz = x * dy - y * dx
    n[a] += nx
    n[b] += nx
    n[c] += nx
    n[a + 1] += ny
    n[b + 1] += ny
    n[c + 1] += ny
    n[a + 2] += nz
    n[b + 2] += nz
    n[c + 2] += nz
  }
}
const vs = `#version 300 es
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 color;
layout(location=3) in vec3 rest;
uniform vec4 base;
uniform vec2 rotation,resolution;
out vec3 vNormal,albedo,vPoint,vRest;
void main(){
 mat2 r=mat2(rotation.x,-rotation.y,rotation.y,rotation.x);
 vec2 p=(r*position.xy)*vec2(base.z,1.)+base.xy;
 gl_Position=vec4(2.*p*base.w/resolution-1.,-position.z*.11,1.);
 vPoint=vec3(r*position.xy,position.z);
 vNormal=vec3(r*normalize(normal).xy,normalize(normal).z);
 vRest=rest;albedo=color;
}`
const fs = `#version 300 es
precision highp float;
in vec3 vNormal,albedo,vPoint,vRest;
uniform vec4 base;
uniform vec3 lights[4];
uniform float palmY;
uniform vec4 joints[20];
uniform vec2 rotation;
out vec4 pixel;
float bell(float x){return exp(-x*x);}
float hash(vec2 p){
 vec3 v=fract(p.xyx*.1031);
 v+=dot(v,v.yzx+33.33);
 return fract((v.x+v.y)*v.z);
}
float grain(vec2 p){
 vec2 a=floor(p),f=fract(p);
 f=f*f*(3.-2.*f);
 return mix(mix(hash(a),hash(a+vec2(1,0)),f.x),mix(hash(a+vec2(0,1)),hash(a+vec2(1)),f.x),f.y)-.5;
}
void main(){
 vec3 n=normalize(vNormal);
 vec3 view=vec3(0.,0.,1.);
 vec3 p=vRest;
 float pores=grain(p.xy*61.);
 float mottle=grain(p.xy*7.+base.z);
 // Texture coordinates remain attached to the skin as the mesh moves.
 float dorsal=smoothstep(-.3,.22,p.z);
 float tendon=0.,ridge=0.,blush=0.,fold=0.,nail=0.,rim=0.,occlusion=0.;
 mat2 local=mat2(rotation.x,rotation.y,-rotation.y,rotation.x);
 vec3 world=vec3(local*vPoint.xy,vPoint.z);
 // One broad light above the right side of the keyboard. Undo the
 // left-hand mirror before testing the finger bones for self-shadow.
 vec3 key=normalize(vec3(.84*base.z,.42,.85));
 vec3 source=vec3(local*key.xy,key.z);
 vec3 surfaceNormal=vec3(local*n.xy,n.z);
 float shadow=0.;
 for(int f=0; f<5; f++){
  int k=f*4;
  if(f>0){
   vec2 delta=world.xy-joints[k].xy;
   float band=smoothstep(-3.68,-1.6,p.y)*(1.-smoothstep(-.33,.42,p.y));
   float dx=delta.x+delta.y*joints[k].x*.162+.022*sin(delta.y*3.+float(f));
   ridge+=band*dx*2.34*bell(dx*6.2);
   tendon+=band*bell(dx*6.);
   blush+=.78*exp(-dot(delta,delta)*6.);
  }
  for(int i=0;i<3;i++){
    vec3 a=joints[k+i].xyz,b=joints[k+i+1].xyz;
    vec3 along=b-a;
    vec3 delta=world-a;
    float u=clamp(dot(delta,along)/dot(along,along),0.,1.);
    vec3 d=delta-u*along;
    float r=mix(joints[k+i].w,joints[k+i+1].w,u);
    float distanceToBone=max(.001,length(d));
    float facing=max(0.,-dot(surfaceNormal,d)/distanceToBone);
    occlusion+=facing*max(0.,1.-distanceToBone/(r*3.3))*.45;
    // A nearby finger can block the soft light even on the back of a
    // neighbouring finger. Widen the penumbra as the gap increases.
    float gap=-dot(d,source);
    float blur=r*.32+.38*max(0.,gap);
    float separation=length(d+gap*source);
    float blocked=(1.-smoothstep(r-.14,r+blur,separation))*smoothstep(.9*r,1.8*r,gap);
    shadow=max(shadow,blocked*(1.-smoothstep(.75,2.35,gap)));
    if(i>0){
     vec2 dir=normalize(b.xy-joints[k+i-1].xy);
     vec2 q=mat2(dir.y,dir.x,-dir.x,dir.y)*delta.xy;
     float t=(q.y+.15*q.x*q.x+.009*sin(31.*q.x+float(k)))/.068;
     float mask=bell(q.x*4.97)*bell(delta.z*1.65);
     fold+=mask*(bell(t*3.5)+.61*bell((t+1.)*4.)+.49*bell((t-.88)*3.9));
     blush+=exp(-dot(delta,delta)*6.3);
    }
  }
 }
 float back=dorsal*smoothstep(-3.74,-2.73,p.y)*(1.-smoothstep(-1.,-.03,p.y));
 float v=p.x+.14*p.y+.081*sin(3.74*p.y+base.z)+.032*mottle+.23*base.z;
 float vein=back*(bell(v*12.)+.63*bell((v-.49*max(0.,p.y+2.87))*10.));
 ridge+=v*bell(v*10.)*back*1.31;
 n=normalize(n+vec3(ridge+.064*pores,.036*mottle,.0));
 // Nail beds lie along the distal phalanges in rest space.
 if(p.x< -2.64 && p.z< -1.68){
   vec3 a=p-vec3(-3.105,-.148,-2.404);
   vec3 axis=normalize(vec3(-.47,.814,-.497));
   vec3 side=normalize(cross(axis,vec3(-.78,-.59,-.37)));
   float h=dot(a,axis)/.334;
   float boundary=length(vec2(dot(a,side)/.229,h));
   nail=(1.-smoothstep(.78,1.04,boundary))*(1.-smoothstep(.38,.532,length(a)));
   rim=nail*smoothstep(.49,.75,h);
 } else if (p.y>1.38){
   vec3 end=p.x< -1.?vec3(-1.996,3.17,-.866):p.x<.3?vec3(-.324,3.837,-.731):p.x<1.51?vec3(1.007,3.342,-.57):vec3(1.845,1.916,-.805);
   vec3 a=p-end;
   float boundary=length(vec2((a.x+.008)/.18,(a.y+.155)/.305));
   nail=(1.-smoothstep(.78,1.06,boundary))*smoothstep(.015,.08,a.z);
   rim=nail*smoothstep(-.035,.069,a.y);
 }
 float fingertip=smoothstep(.65,2.35,p.y);
 vec3 reflectance=albedo*vec3(.885,.81,.772)+pores*.035+mottle*.025;
 reflectance+=tendon*.032+blush*vec3(.049,-.018,-.018)+fingertip*vec3(.033,.0,-.006);
 reflectance-=vein*vec3(.046,.019,.0)+fold*vec3(.108,.10,.08);
 reflectance=mix(reflectance,vec3(.825,.604,.502)+.101*rim,nail);
 reflectance*=.939;
 float shade=.271+.247*dot(n,key)+.103*n.z;
 float glint=pow(max(0.,dot(n,normalize(key+view))),20.);
 vec3 col=reflectance*max(.115,shade)+glint*.018;
 col*=1.-.37*shadow;
 vec3 warm=vec3(0.);
 for(int i=0;i<4;i++){
  vec3 ray=vec3(lights[i].xy-vec2(0.,2.76),3.54)-vPoint;
  vec3 l=normalize(ray);
  float atten=lights[i].z/(1.62+.30*dot(ray,ray));
  float diffuse=clamp(.18+.82*dot(n,l),0.,1.);
  float spec=pow(max(0.,dot(n,normalize(l+view))),19.);
  warm+=atten*vec3(1.,.81,.54)*(reflectance*diffuse+.078*spec);
  // Lit keys scatter warm light into the edges of the finger pads.
  vec2 bounce=lights[i].xy-vec2(0.,4.13)-vPoint.xy;
  float spill=lights[i].z*exp(-.65*bounce.x*bounce.x-.32*bounce.y*bounce.y);
  warm+=vec3(.16,.097,.04)*spill*(.16+.86*pow(1.-clamp(n.z,0.,1.),1.22));
 }
 // Compress overlapping key lights together to preserve the hue and
 // avoid bright orange patches across the entire hand on large chords.
 col+=.61*warm/(1.+2.1*warm.r);
 col+=nail*(.014+glint*.047)*vec3(1.,.81,.61);
 col*=max(.32,1.-.83*occlusion);
 if(p.y< -3.58){
  float fiber=.006*sin(104.*p.x)+.017*pores+.013*sin(7.66*p.y+p.x*1.38);
  float seam=exp(-pow(abs(p.y+3.78)*19.,2.))+.61*exp(-pow(abs(p.y+4.84)*23.,2.));
  col=vec3(.103,.11,.138)*(shade+seam*.26)+fiber+.022*glint;
 }
 // The falloff is anchored to the edge of the piano as the wrist moves.
 float pool=smoothstep(-4.1,1.55,vPoint.y+palmY);
 col*=(.39+.59*pool)*(.79+.21*smoothstep(-3.65,-.2,p.y));
 pixel=vec4(col,1.);
}`
export class Hands {
  constructor(canvas) {
    this.canvas = canvas
    const g = (this.gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: false,
      antialias: true,
    }))
    if (!g) return
    const program = g.createProgram()
    for (const [type, src] of [
      [g.VERTEX_SHADER, vs],
      [g.FRAGMENT_SHADER, fs],
    ]) {
      const s = g.createShader(type)
      g.shaderSource(s, src)
      g.compileShader(s)
      if (!g.getShaderParameter(s, g.COMPILE_STATUS)) {
        console.warn(g.getShaderInfoLog(s))
        return
      }
      g.attachShader(program, s)
    }
    g.linkProgram(program)
    if (!g.getProgramParameter(program, g.LINK_STATUS)) {
      console.warn(g.getProgramInfoLog(program))
      return
    }
    g.useProgram(program)
    this.loc = (name) => g.getUniformLocation(program, name)
    g.enable(g.DEPTH_TEST)
    this.buffers = [posed, normals, colors, point].map((data, i) => {
      const buffer = g.createBuffer()
      g.bindBuffer(g.ARRAY_BUFFER, buffer)
      g.bufferData(g.ARRAY_BUFFER, data, i < 2 ? g.DYNAMIC_DRAW : g.STATIC_DRAW)
      g.enableVertexAttribArray(i)
      g.vertexAttribPointer(i, 3, i === 2 ? g.UNSIGNED_BYTE : g.FLOAT, i === 2, 0, 0)
      return buffer
    })
    g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, g.createBuffer())
    g.bufferData(g.ELEMENT_ARRAY_BUFFER, indices, g.STATIC_DRAW)
    this.ready = true
  }
  resize({ w, h, d, line, rail, kh, u }) {
    const scale = (this.scale = Math.min(2, Math.max(d, 1.5)))
    this.canvas.width = Math.round(w * scale)
    this.canvas.height = Math.ceil((h - line - rail) * scale)
    this.canvas.style.height = h - line - rail + 'px'
    this.canvas.style.maskImage = 'none'
    this.gl?.viewport(0, 0, this.canvas.width, this.canvas.height)
  }
  frame(piece, time, lit, { w, h, d, line, rail, kh, u, origin }) {
    const g = this.gl
    g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT)
    g.uniform2f(this.loc('resolution'), this.canvas.width, this.canvas.height)
    const unit = u * this.scale,
      front = (h - line - rail - kh) / u
    const result = []
    const poses = handPoses(piece, time, origin, kh / u)
    for (const current of poses) {
      if (!current) continue
      const { dir, offset, by, joints, shadow, co, si } = current
      deform(current)
      result.push(shadow)
      const lights = new Float32Array(12)
      // Choose nearby reflections separately for each hand so the second
      // half of a chord cannot switch off the light over the first hand.
      const local = lit.map((e) => {
        const x = (e.x - origin - offset) * dir
        const power = e.power * smooth(e.age / 0.048)
        return { x, power, strength: power / (6 + x * x) }
      })
      local.sort((a, b) => b.strength - a.strength)
      for (const [i, light] of local.slice(0, 4).entries())
        lights.set([light.x, kh / u - by - 0.87, light.power], i * 3)
      for (let i = 0; i < 2; i++) {
        g.bindBuffer(g.ARRAY_BUFFER, this.buffers[i])
        g.bufferSubData(g.ARRAY_BUFFER, 0, i === 0 ? posed : normals)
      }
      g.uniform2f(this.loc('rotation'), co, si)
      g.uniform4f(this.loc('base'), offset, front + by, dir, unit)
      g.uniform1f(this.loc('palmY'), by)
      g.uniform3fv(this.loc('lights'), lights)
      g.uniform4fv(this.loc('joints'), joints)
      g.drawElements(g.TRIANGLES, indices.length, g.UNSIGNED_SHORT, 0)
    }
    return result
  }
}
