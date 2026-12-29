// Public domain sources and conversion details are listed in docs/credits.md.
// Für Elise, WoO 59. Breitkopf & Härtel, 1888, via Mutopia #931.
// Each staff contains [start tick, MIDI pitch, tick count], 384 ticks per quarter.
import elise from './elise.json' with { type: 'json' }

function beethoven(keyX) {
  const events = []
  // A two-sixteenth pickup precedes the first complete 3/8 bar. Use one
  // expressive clock for both staves, including the grace notes and triplets.
  const clock = [0.088]
  for (let i = 0; i < 60096; i++) {
    const bar = (i - 192) / 576
    const rit = Math.max(0, (bar - 101) / 3)
    const pace =
      1 +
      0.034 * Math.cos(bar * 1.67) +
      0.018 * Math.sin(bar * 6.28) +
      0.26 * rit ** 2 +
      (bar < 1 ? 0.065 : 0)
    clock.push(clock[i] + (pace * 60) / (66 * 384))
  }
  for (const [staff, notes] of elise.entries()) {
    for (const [i, [tick, n, ticks]] of notes.entries()) {
      // Keep the repeated high notes under the right hand as the left returns to bass.
      const hand = n >= 75 ? 1 : 1 - staff
      const pos = (tick + 384) % 576
      const bar = Math.floor((tick - 192) / 576)
      const emphatic = tick >= 35136 && tick < 44448
      const phrase = 0.92 + 0.07 * Math.sin(bar * 0.83) + (emphatic ? 0.16 : 0)
      const top = notes[i + 1]?.[0] !== tick
      const strength = hand ? (top ? 0.68 : 0.45) : pos === 0 ? 0.53 : 0.406
      const v =
        (strength + 0.032 * Math.cos(tick / 98) + (ticks >= 192 ? 0.043 : 0)) *
        phrase *
        (ticks < 44 ? 0.72 : 1)
      // Give the short upper-neighbour ornament room to speak.
      const at = tick === 15925 ? clock[15908] : clock[tick]
      const last = tick === 59904
      const end = tick === 15744 ? clock[15908] : clock[tick + ticks]
      const dur = last ? 1.44 : Math.max(0.04, (end - at) * (emphatic && !hand ? 0.72 : 0.91))
      const arpeggio =
        tick >= 192 && (tick < 13536 || (tick >= 21312 && tick < 35136) || tick >= 47808)
      const pedal = last
        ? at + 2.1
        : Math.max(
            at + dur,
            arpeggio && pos < 288 && !hand
              ? clock[tick - pos + 576]
              : end + (ticks < 96 ? 0.025 : 0.075),
          )
      events.push({ hand, n, x: keyX(n), at, dur, v, pedal })
    }
  }
  events.sort((a, b) => a.at - b.at)
  return { title: 'Für Elise', composer: 'L. van Beethoven', events, duration: clock[59904] + 4.4 }
}

// J. S. Bach, BWV 846, Prelude I, BGA XIV, ed. Franz Kroll, 1866,
// printed pp. 3–4. Each row gives the five pitches of one repeating figure.
const figures = [
  [60, 64, 67, 72, 76],
  [60, 62, 69, 74, 77],
  [59, 62, 67, 74, 77],
  [60, 64, 67, 72, 76],
  [60, 64, 69, 76, 81],
  [60, 62, 66, 69, 74],
  [59, 62, 67, 74, 79],
  [59, 60, 64, 67, 72],
  [57, 60, 64, 67, 72],
  [50, 57, 62, 66, 72],
  [55, 59, 62, 67, 71],
  [55, 58, 64, 67, 73],
  [53, 57, 62, 69, 74],
  [53, 56, 62, 65, 71],
  [52, 55, 60, 67, 72],
  [52, 53, 57, 60, 65],
  [50, 53, 57, 60, 65],
  [43, 50, 55, 59, 65],
  [48, 52, 55, 60, 64],
  [48, 55, 58, 60, 64],
  [41, 53, 57, 60, 64],
  [42, 48, 57, 60, 63],
  [44, 53, 59, 60, 62],
  [43, 53, 55, 59, 62],
  [43, 52, 55, 60, 64],
  [43, 50, 55, 60, 65],
  [43, 50, 55, 59, 65],
  [43, 51, 57, 60, 66],
  [43, 52, 55, 60, 67],
  [43, 50, 55, 60, 65],
  [43, 50, 55, 59, 65],
  [36, 48, 55, 58, 64],
]
function bach(keyX) {
  let time = 0.09
  const events = []
  for (let bar = 0; bar < 35; bar++) {
    const pulse =
      (15 / 68) * (1 + 0.022 * Math.cos(bar * 1.53) + ([0.05, 0.1, 0.22, 0.26][bar - 31] ?? 0))
    const atStep = (i) =>
      time +
      pulse * (i + 0.041 * Math.sin((i * Math.PI) / 4) + (bar === 33 ? 1.5 * (i / 16) ** 5 : 0))
    const swell = 0.88 + 0.17 * Math.sin((bar * Math.PI) / 36) + 0.066 * Math.sin(bar * 0.88)
    function note(hand, n, i, count, velocity) {
      const at = atStep(i),
        dur = (atStep(i + count) - at) * 0.945
      const pedal = Math.max(at + dur, atStep(bar >= 32 ? 16 : i < 8 ? 8 : 16) + 0.014)
      const v = velocity * swell * (1 + 0.044 * Math.sin(2.53 * i + bar))
      events.push({ hand, n, x: keyX(n), at, dur, v, pedal, holdBass: !hand && i % 8 === 1 })
    }
    if (bar < 32) {
      for (const offset of [0, 8]) {
        const row = figures[bar]
        note(0, row[0], offset, 8, 0.545)
        note(0, row[1], offset + 1, 7, 0.45)
        for (const [i, k] of [2, 3, 4, 2, 3, 4].entries())
          note(1, row[k], offset + i + 2, 1, [0.47, 0.52, 0.63, 0.46, 0.5, 0.56][i])
      }
    } else if (bar < 34) {
      note(0, 36, 0, 16, 0.54)
      note(0, bar === 32 ? 48 : 47, 1, 15, 0.46)
      const run =
        bar === 32
          ? [53, 57, 60, 65, 60, 57, 60, 57, 53, 57, 53, 50, 53, 50]
          : [67, 71, 74, 77, 74, 71, 74, 71, 67, 71, 62, 65, 64, 62]
      run.forEach((n, i) => note(1, n, i + 2, 1, 0.43 + 0.19 * Math.sin(((i + 3) * Math.PI) / 17)))
    } else {
      for (const n of [36, 48, 64, 67, 72]) note(n > 48 ? 1 : 0, n, 0, 16, n === 72 ? 0.61 : 0.46)
    }
    time = atStep(16)
  }
  return { title: 'Prelude in C major', composer: 'J. S. Bach', events, duration: time + 3.1 }
}
export const classical = (keyX) => [beethoven(keyX), bach(keyX)]
