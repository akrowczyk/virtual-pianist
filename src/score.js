import { classical } from './classical.js'
// Original scores. Durations in the melody lines are eighth notes.
// A colon adds a lower voice to the attack. The bass carries the pedal.
const afterglow = [
  ['D2 m', 'A4/D43 F5 E5 F5 D5 A4'],
  ['B1 b', 'C52 D5 A43 F4 G4'],
  ['F2 M', 'A43 C5 G5 F5 E5 C5'],
  ['C2 M', 'E52 D5 C52 G43'],
  ['D2 m', 'F42 A4 D52 E5 F52'],
  ['B1 b', 'A53 G5 F52 D5 C5'],
  ['G2 m', 'B42 D5 F5 E5 D5 C5 B4'],
  ['A1 M', 'A44 R2 E4 A4'],
  ['D2 m', 'D5/A43 E5 F52 E5 D5'],
  ['C2 M', 'G5/C53 F5 E52 C5 G4'],
  ['B1 b', 'A4/F43 C5 D52 C5 A4'],
  ['F2 M', 'G4 E4 F43 G4 A4 C5'],
  ['G2 m', 'D5/B42 G52 F5 D5 B4 G4'],
  ['D2 m', 'A4/F42 D5 A5 E53 D5'],
  ['B1 b', 'C5/F42 B4 A4 G42 F4 E4'],
  ['A1 M', 'E4/C#44 R2 A4 C#5'],
  ['D2 m', 'F5/A42 E5 D5 A52 D5 E5'],
  ['B1 b', 'F5/D52 E5 F5 G52 F5 D5'],
  ['F2 M', 'C5/A42 A5 C6 A52 G5 F5'],
  ['C2 M', 'E5/G42 C5 E5 G53 C5'],
  ['D2 m', 'D5/A42 F5 A5 D62 C6 A5'],
  ['B1 b', 'B5/F53 A5 F52 D5 C5'],
  ['G2 m', 'D5/G42 E5 F5 B52 A5 G5'],
  ['A1 M', 'E5/A43 D5 C#52 A4 E5'],
  ['B1 b', 'F5/D53 E5 D52 A4 F4'],
  ['F2 M', 'A44 C52 G4 A4'],
  ['C2 M', 'E52 D5 C53 G4 E4'],
  ['D2 m', 'F4/D43 A4 D54'],
  ['G2 m', 'B43 A4 G42 D4 F4'],
  ['B1 b', 'A43 F4 D42 E4 F4'],
  ['A1 M', 'E43 D4 C#42 A3 C#4'],
  ['D2 m', 'D44 R A4 E5 F5'],
  ['B1 b', 'D53 A4 F44'],
  ['C2 M', 'E43 G4 C54'],
  ['D2 m', 'A42 F4 E4 D44'],
  ['D2 m', 'A4/D48'],
]
const tide = [
  ['E2 m', 'B43 E5 F#5 G5'],
  ['C2 M', 'E54 G4 A4'],
  ['G2 M', 'B42 D5 B4 A4 G4'],
  ['D2 M', 'F#43 A43'],
  ['E2 m', 'G42 B4 E52 B4'],
  ['C2 M', 'C52 G5 F#52 E5'],
  ['A2 m', 'D52 C5 B4 A4 G4'],
  ['B1 M', 'F#45 B4'],
  ['C2 M', 'G5/E53 F#5 E5 C5'],
  ['D2 M', 'A5/F#53 E5 D5 A4'],
  ['B1 m', 'B4/F#42 F#5 D5 B4 A4'],
  ['E2 m', 'G42 B4 E53'],
  ['C2 M', 'G5/C52 B5 A52 G5'],
  ['A2 m', 'E5/C52 D5 C52 B4'],
  ['D2 M', 'A42 D5 F#5 E5 D5'],
  ['B1 M', 'D#54 B42'],
  ['E2 m', 'B4/G43 E5 F#5 G5'],
  ['C2 M', 'E54 G4 A4'],
  ['G2 M', 'B42 D5 B4 A4 G4'],
  ['D2 M', 'F#43 D53'],
  ['A2 m', 'E53 C5 B4 A4'],
  ['C2 M', 'G43 C53'],
  ['B1 M', 'B43 A4 G4 F#4'],
  ['E2 m', 'E4/B46'],
]
const linen = [
  ['F2 M', 'C52 A4 G4 A42 C52'],
  ['A2 m', 'E53 D5 C52 A42'],
  ['B1 b', 'F52 D5 C5 B42 D52'],
  ['C2 M', 'G44 E42 G42'],
  ['D2 m', 'A42 D5 E5 F52 A52'],
  ['G2 m', 'G53 D5 B42 G42'],
  ['C2 M', 'E52 C5 G4 E42 D42'],
  ['F2 M', 'F46 A4 C5'],
  ['B1 b', 'D5/F42 F5 G5 A52 F52'],
  ['C2 M', 'E53 G5 C62 G52'],
  ['A2 m', 'A5/E52 E5 D5 C52 E52'],
  ['D2 m', 'F53 E5 D52 A42'],
  ['G2 m', 'B42 D5 E5 F52 D52'],
  ['B1 b', 'C53 B4 A42 F42'],
  ['C2 M', 'G42 C5 E5 D52 G42'],
  ['F2 M', 'A4/F46 C5 A4'],
  ['D2 m', 'F42 A4 C5 D52 A42'],
  ['C2 M', 'E43 G4 C52 E52'],
  ['B1 b', 'D52 F5 C5 B42 G42'],
  ['F2 M', 'A4/F48'],
]
const pitch = (s) =>
  12 * (+s.at(-1) + 1) +
  { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 10 }[s[0]] +
  (s.includes('#') ? 1 : 0)
// Hand span measured in white key widths, including a little clearance for an octave.
export const handSpan = 7.1
export const black = (n) => [1, 3, 6, 8, 10].includes(n % 12)
export const whites = Array.from({ length: 88 }, (_, i) => 21 + i).filter((n) => !black(n))
export function keyX(n) {
  if (!black(n)) return whites.indexOf(n) + 0.5
  return whites.indexOf(n + 1) + { 1: -0.09, 3: 0.09, 6: -0.12, 8: 0, 10: 0.12 }[n % 12]
}
function compose(title, bars, bpm, beats, pattern) {
  const events = []
  let time = 0.085
  bars.forEach(([bass, line], bar) => {
    const [root, quality] = bass.split(' ')
    const base = pitch(root) - (quality === 'b' ? 1 : 0)
    const third = quality === 'm' ? 3 : 4
    const last = bar === bars.length - 1
    const swell = Math.sin((Math.PI * bar) / bars.length)
    const rit = last ? 1.47 : bar === bars.length - 2 ? 1.24 : bar % 8 === 7 ? 1.09 : 1
    const step = (30 / bpm) * rit * (1 + 0.027 * Math.cos(bar * 1.71))
    const dynamics = (0.84 + 0.18 * swell + 0.055 * Math.sin(bar * 1.49)) * (last ? 0.74 : 1)
    const start = (i) => time + step * (i + 0.036 * Math.sin((i * Math.PI * 2) / beats))
    const pedal = start(beats) + 0.05
    function add(hand, n, i, len, v, dt = 0) {
      const at = start(i) + dt
      const dur = Math.max(0.1, start(i + len) - start(i) - 0.043)
      events.push({
        hand,
        n,
        x: keyX(n),
        at,
        dur,
        v: v * dynamics,
        pedal: Math.max(at + dur, pedal),
      })
    }
    const bassNotes = [0, 7, 12, 12 + third, 19, third, 10]
    const arp = last ? [0, 1, 2, 3, 4] : pattern[bar % pattern.length]
    arp.forEach((k, i) => {
      if (k !== null)
        add(
          0,
          base + bassNotes[k],
          i,
          last ? beats - i : i === 0 ? 1.48 : 1,
          [0.56, 0.38, 0.45, 0.4, 0.46, 0.36, 0.41, 0.35][i],
          0.008 * Math.sin(i + bar),
        )
    })
    let i = 0
    for (const token of line.split(' ')) {
      const count = token.startsWith('R')
        ? +(token.slice(1) || 1)
        : Number(token.match(/\d(\d)$/)?.[1] || 1)
      if (!token.startsWith('R')) {
        const notes = token.replace(/(\d)\d$/, '$1').split('/')
        notes.forEach((s, j) => {
          const n = pitch(s) - (s.startsWith('B') && bars !== tide ? 1 : 0)
          add(
            1,
            n,
            i,
            count,
            (j ? 0.45 : 0.71) + 0.045 * Math.cos(i * 2 + bar) + 0.025 * (count - 1),
            0.016 + 0.012 * Math.sin(bar + i) - j * 0.015,
          )
        })
      }
      i += count
    }
    if (i !== beats) throw new Error(title + ' bar ' + bar + ' length ' + i)
    time += step * beats
  })
  events.sort((a, b) => a.at - b.at)
  return { title, events, duration: time + 2.8 }
}
export const pieces = [
  compose('Afterglow', afterglow, 86, 8, [
    [0, 1, 2, 3, 4, 3, 2, 1],
    [0, 1, 2, 3, 2, 1, 5, 1],
    [0, 1, 2, 4, 3, 2, 1, 2],
    [0, 1, 2, 3, 4, 2, 3, 1],
  ]),
  compose('Moonlit Tide', tide, 70, 6, [
    [0, 1, 2, 3, 2, 1],
    [0, 1, 2, 4, 3, 2],
  ]),
  compose('Morning Light', linen, 96, 8, [
    [0, 1, 3, 2, 1, 2, 3, 1],
    [0, 1, 2, null, 3, 2, 1, null],
  ]),
  ...classical(keyX),
]
