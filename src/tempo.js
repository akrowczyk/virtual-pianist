// Give tempo words a conservative interpretation when no playback tempo
// was encoded. Never overwrite a composer's explicit tempo curve.
export function performanceTempos(bars) {
  let current = 96,
    base = current,
    first
  for (const bar of bars) {
    if (bar.restore != null) {
      current = bars[bar.restore].initialTempo
      base = bars[bar.restore].initialBase
    }
    bar.initialBase = base
    bar.initialTempo = current
    const written = bar.tempos.sort((a, b) => a.at - b.at)
    bar.tempos = []
    for (const [i, mark] of written.entries()) {
      if (mark.bpm > 0) {
        current = base = mark.bpm
        first ??= current
        bar.tempos.push(mark)
        continue
      }
      if (written[i + 1]?.bpm) continue
      if (mark.word === 'a tempo' || mark.word === 'tempo primo') {
        current = mark.word === 'a tempo' ? base : (first ?? 96)
        bar.tempos.push({ at: mark.at, bpm: current })
        continue
      }
      const span = (written[i + 1]?.at ?? bar.length) - mark.at
      if (span <= 0) continue
      const steps = Math.min(64, Math.max(1, Math.ceil(span * 8)))
      const change = mark.word.startsWith('accel') ? 0.15 : -0.24
      for (let j = 1; j <= steps; j++) {
        bar.tempos.push({
          at: mark.at + (span * j) / steps,
          bpm: current * (1 + (change * j) / steps),
        })
      }
      current *= 1 + change
    }
  }
}
