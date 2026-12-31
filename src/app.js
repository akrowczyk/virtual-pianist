import { scan, printed, saveScore } from './scan.js'
import { importScore } from './import.js'
import { pieces } from './score.js'
import { Stage } from './stage.js'
import { perform } from './performance.js'
import { Piano } from './piano.js'
const $ = (id) => document.getElementById(id)
const stage = new Stage(),
  live = new Map()
const play = $('play'),
  volume = $('volume'),
  seek = $('seek'),
  body = document.body
let piece = pieces[0],
  expressive = true,
  played = perform(piece),
  piano,
  ctx,
  playing = false,
  speed = 1,
  loop = false,
  prevVolume = 75
let position = 0,
  origin = 0,
  cursor = 0,
  lastMove = 0,
  menu,
  dirty = true,
  preview = true
const clock = () => (playing ? position + (ctx.currentTime - origin) * speed : position)
const format = (t) => Math.floor(t / 60) + ':' + String(Math.floor(t % 60)).padStart(2, '0')
function level() {
  volume.style.setProperty('--pos', volume.value + '%')
  body.classList.toggle('muted', +volume.value === 0)
  $('mute').ariaLabel = +volume.value ? 'Mute' : 'Unmute'
  piano?.volume(+volume.value / 100)
}
function audio() {
  if (!ctx) {
    ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' })
    piano = new Piano(ctx, ctx.destination)
    level()
  }
  if (ctx.state !== 'running')
    ctx.resume().catch(() => {
      $('error').textContent = 'Audio unavailable. Try pressing Play again.'
    })
}
function schedule() {
  if (!playing) return
  const t = clock()
  if (t >= piece.duration) {
    setPosition(loop ? 0 : piece.duration, loop)
    return
  }
  while (cursor < played.events.length && played.events[cursor].at < t + 0.22 * speed) {
    const e = played.events[cursor++]
    if (e.pedal > t) piano.play(e, origin + (e.at - position) / speed, speed)
  }
}
setInterval(schedule, 42)
function setPosition(t, running = playing) {
  $('status').hidden = true
  playing = running
  if (running) audio()
  piano?.reset()
  live.clear()
  position = Math.max(0, Math.min(t, piece.duration))
  preview = position === 0 && !playing
  cursor = 0
  if (playing) {
    origin = ctx.currentTime + 0.048
    schedule()
  }
  body.classList.toggle('playing', running)
  play.ariaLabel = running ? 'Pause' : 'Play'
  play.title = play.ariaLabel + ' (Space)'
  dirty = true
  wake()
}
function toggle() {
  setPosition(clock() >= piece.duration ? 0 : clock(), !playing)
}
const subtitle = document.querySelector('.instrument')
function currentMark(list, t) {
  let lo = 0,
    hi = list.length
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (list[mid].at <= t + 1e-6) lo = mid + 1
    else hi = mid
  }
  return list[lo - 1]
}
function updateMarkings(t) {
  if (!piece.imported) return
  const at = Math.max(t, played.events[0].at)
  const bar = currentMark(piece.measures, at)
  const tempo = currentMark(piece.tempos, at)
  const note = currentMark(played.events, at)
  const info = [
    bar?.number && 'Bar ' + bar.number,
    bar?.meter,
    tempo && '♩ = ' + Math.round(tempo.bpm),
    note?.dynamic,
  ]
    .filter(Boolean)
    .join('  ·  ')
  const label = info || piece.composer || piece.format
  if (subtitle.textContent !== label) subtitle.textContent = label
}
function choose(i, running = playing) {
  piece = pieces[(i + pieces.length) % pieces.length]
  played = expressive ? perform(piece) : piece
  $('expression').hidden = piece.format === 'MIDI'
  $('name').textContent = piece.title
  $('name').title = piece.title
  $('saveScore').hidden = !piece.scan
  const warnings = piece.warnings || []
  const order = piece.sections || []
  $('review').hidden = !warnings.length && order.length < 2
  $('review').classList.toggle('valid', !warnings.length)
  $('warningHelp').hidden = $('warningList').hidden = !warnings.length
  $('reviewCount').textContent = !warnings.length
    ? 'Playback order'
    : 'Review ' + warnings.length + (warnings.length === 1 ? ' score warning' : ' score warnings')
  const starts = new Map()
  if (warnings.length) {
    for (const m of piece.measures) if (!starts.has(m.number)) starts.set(m.number, m.at)
  }
  $('warningTitle').textContent = warnings.length ? 'Score review' : 'Playback order'
  $('warningList').replaceChildren(
    ...warnings.map((message) => {
      const item = document.createElement('li')
      const at = starts.get(message.match(/^Bar (.+?) — /)?.[1])
      if (at == null) item.textContent = message
      else {
        const link = document.createElement('button')
        link.type = 'button'
        link.textContent = message
        link.title = 'Go to ' + format(Math.max(0, at))
        link.onclick = () => {
          $('warnings').close()
          setPosition(Math.max(0, at))
        }
        item.append(link)
      }
      return item
    }),
  )
  subtitle.classList.toggle('markings', piece.imported === true)
  subtitle.textContent = piece.composer || piece.format || 'Concert Grand'
  subtitle.title = [piece.composer, piece.format].filter(Boolean).join(' · ')
  document.title = piece.title + ' · Concert Grand'
  $('duration').textContent = format(piece.duration)
  seek.max = piece.duration
  setPosition(0, running)
}
function wake() {
  lastMove = performance.now()
  body.classList.remove('idle')
}
function closeMenu() {
  if (menu) {
    menu.hidden = true
    menu.previousElementSibling.setAttribute('aria-expanded', false)
    menu = null
  }
}
function dropdown(id, items, selected, action) {
  const target = $(id),
    trigger = target.previousElementSibling
  function update() {
    Array.from(target.children).forEach((b, i) => b.setAttribute('aria-pressed', selected(i)))
  }
  const append = (label, i) => {
    const b = document.createElement('button')
    if (typeof label === 'string') b.textContent = label
    else b.append(label)
    b.onclick = () => {
      action(i)
      update()
      closeMenu()
      trigger.focus({ preventScroll: true })
    }
    target.appendChild(b)
  }
  items.forEach(append)
  trigger.onclick = () => {
    $('status').hidden = true
    if (menu === target) return closeMenu()
    closeMenu()
    update()
    menu = target
    menu.hidden = false
    trigger.setAttribute('aria-expanded', true)
    target.querySelector('[aria-pressed=true]')?.scrollIntoView({ block: 'nearest' })
  }
  return append
}
function pieceLabel(p) {
  const label = document.createDocumentFragment()
  const title = document.createElement('div')
  title.textContent = p.title
  title.title = p.title
  if (p.composer || p.format) {
    const sub = document.createElement('small')
    sub.textContent = [p.warnings?.length ? 'Review score' : '', p.composer, p.format]
      .filter(Boolean)
      .join(' · ')
    title.append(sub)
  }
  const duration = document.createElement('span')
  duration.textContent = format(p.duration)
  label.append(title, duration)
  return label
}
const appendPiece = dropdown('pieces', pieces.map(pieceLabel), (i) => pieces[i] === piece, choose)
let notice,
  loading = false
function announce(message, error = false) {
  const status = $('status')
  clearTimeout(notice)
  status.textContent = message
  status.hidden = false
  status.classList.toggle('problem', error)
  notice = setTimeout(() => (status.hidden = true), error ? 7500 : 3600)
}
async function openFiles(files) {
  if (!files.length || loading) return
  closeMenu()
  loading = true
  $('import').disabled = true
  if (files.some(printed) && playing) setPosition(clock(), false)
  const start = pieces.length,
    issues = []
  try {
    for (const file of files) {
      try {
        const results = printed(file) ? await scan(file) : [await importScore(file)]
        for (const next of results) {
          appendPiece(pieceLabel(next), pieces.length)
          pieces.push(next)
          if (next.omitted)
            issues.push(
              'Skipped ' +
                next.omitted +
                (next.omitted === 1 ? ' note' : ' notes') +
                ' outside the piano range.',
            )
        }
      } catch (error) {
        issues.push(error.message)
      }
    }
    const count = pieces.length - start
    if (count) {
      choose(start, false)
      const info =
        count > 1
          ? count + ' scores added'
          : piece.format +
            ' · ' +
            played.events.length.toLocaleString() +
            (played.events.length === 1 ? ' note' : ' notes')
      const flagged = pieces.slice(start).filter((p) => p.warnings.length)
      if (flagged.length) {
        const score = flagged[0]
        const prefix = count > 1 ? score.title + ' · ' : ''
        announce(prefix + score.warnings[0] + (issues.length ? ' — ' + issues[0] : ''), true)
      } else
        announce(
          info +
            (piece.scan ? ' · Check playback for recognition errors.' : ' · Press Play') +
            (issues.length ? ' — ' + issues[0] : ''),
          !!issues.length,
        )
    } else if (issues.length) announce(issues[0], true)
  } finally {
    loading = false
    $('import').disabled = false
    wake()
  }
}
$('review').onclick = () => {
  closeMenu()
  $('status').hidden = true
  const order = piece.sections || []
  const selected = currentMark(order, Math.max(clock(), order[0]?.at ?? 0))
  const container = $('sections')
  container.replaceChildren()
  if (order.length > 1)
    for (const section of order) {
      const row = document.createElement('button')
      row.type = 'button'
      const bars =
        section.from === section.to
          ? 'Bar ' + section.from
          : 'Bars ' + section.from + '–' + section.to
      row.textContent = section.via + ' · ' + bars
      const time = document.createElement('time')
      time.textContent = format(Math.max(0, section.at))
      row.append(time)
      if (section === selected) row.setAttribute('aria-current', 'true')
      row.onclick = () => {
        $('warnings').close()
        setPosition(Math.max(0, section.at))
      }
      container.append(row)
    }
  $('warningList').scrollTop = 0
  $('warnings').showModal()
  if (!piece.warnings.length)
    container.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' })
}
$('saveScore').onclick = () => saveScore(piece.scan)
$('import').onclick = () => $('files').click()
$('files').onchange = () => {
  const files = Array.from($('files').files)
  $('files').value = ''
  openFiles(files)
}
const drop = $('drop')
for (const event of ['dragenter', 'dragover'])
  window.addEventListener(event, (e) => {
    if (!e.dataTransfer.types.includes('Files')) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'copy'
    drop.hidden = false
    wake()
  })
window.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) drop.hidden = true
})
window.addEventListener('drop', (e) => {
  e.preventDefault()
  drop.hidden = true
  openFiles(Array.from(e.dataTransfer.files))
})
window.addEventListener('dragend', () => (drop.hidden = true))
$('status').onclick = () => ($('status').hidden = true)
const rates = [0.5, 0.75, 1, 1.25, 1.5, 2]
dropdown(
  'speeds',
  [...rates.map((n) => n + '×'), 'Expressive'],
  (i) => (i === rates.length ? expressive : rates[i] === speed),
  (i) => {
    const t = clock()
    if (i === rates.length) {
      expressive = !expressive
      played = expressive ? perform(piece) : piece
      setPosition(t)
      return
    }
    speed = rates[i]
    $('speed').textContent = speed + '×'
    setPosition(t)
  },
)
const expression = $('speeds').lastElementChild
expression.id = 'expression'
expression.title = 'Shape timing and touch during playback'
play.onclick = toggle
$('previous').onclick = () => choose(pieces.indexOf(piece) - 1)
$('next').onclick = () => choose(pieces.indexOf(piece) + 1)
volume.oninput = level
seek.oninput = () => setPosition(+seek.value)
$('mute').onclick = () => {
  if (+volume.value) {
    prevVolume = +volume.value
    volume.value = 0
  } else volume.value = prevVolume
  level()
}
$('loop').onclick = () => $('loop').setAttribute('aria-pressed', (loop = !loop))
$('sparks').onclick = () => {
  $('sparks').setAttribute('aria-pressed', (stage.fx = !stage.fx))
  dirty = true
}
$('fingers').hidden = !stage.hands.ready
$('fingers').onclick = () => {
  $('fingers').setAttribute('aria-pressed', (stage.showHands = !stage.showHands))
  $('hands').hidden = !stage.showHands
  dirty = true
}
$('full').onclick = () => {
  if (document.fullscreenElement) document.exitFullscreen()
  else if (document.documentElement.requestFullscreen)
    document.documentElement.requestFullscreen().catch(() => {})
}
$('full').hidden = !document.fullscreenEnabled
document.onfullscreenchange = () => {
  $('full').ariaLabel = document.fullscreenElement ? 'Exit full screen' : 'Full screen'
  $('full')
    .querySelector('path')
    .setAttribute(
      'd',
      document.fullscreenElement
        ? 'M8 3v6H2m14-6v6h6M8 21v-6H2m14 6v-6h6'
        : 'M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5',
    )
}
document.addEventListener('keydown', (e) => {
  if ($('scan').open || $('warnings').open || e.ctrlKey || e.altKey || e.metaKey) return
  wake()
  if (e.key === 'Escape') return closeMenu()
  if (e.key === ' ' && e.target.closest('.menu')) return
  if (['ArrowRight', 'ArrowLeft'].includes(e.key) && e.target !== volume) {
    e.preventDefault()
    setPosition(clock() + (e.key === 'ArrowRight' ? 5 : -5))
    return
  }
  const key = {
    o: 'import',
    ' ': 'play',
    m: 'mute',
    r: 'loop',
    f: 'full',
    s: 'sparks',
    h: 'fingers',
  }[e.key.toLowerCase()]
  if (key && !e.repeat && !$(key).hidden) {
    e.preventDefault()
    $(key).click()
  }
})
document.addEventListener('pointerdown', (e) => {
  wake()
  if (!e.target.closest('.select')) closeMenu()
})
document.addEventListener('pointermove', wake)
function lift(id) {
  live.get(id)?.release?.()
  live.delete(id)
  dirty = true
}
function strike(e) {
  const key = stage.keyAt(e.clientX, e.clientY)
  if (live.get(e.pointerId)?.n === key?.n) return
  lift(e.pointerId)
  if (!key) return
  audio()
  preview = false
  const note = { ...key, manual: true, at: clock(), dur: Infinity, v: 0.79 }
  note.release = piano.play(note, ctx.currentTime, 1, true)
  live.set(e.pointerId, note)
}
stage.canvas.onpointerdown = (e) => {
  stage.canvas.setPointerCapture(e.pointerId)
  strike(e)
}
stage.canvas.onpointermove = (e) => {
  stage.canvas.style.cursor = stage.keyAt(e.clientX, e.clientY) ? 'pointer' : 'default'
  if (stage.canvas.hasPointerCapture(e.pointerId)) strike(e)
}
stage.canvas.onlostpointercapture = (e) => lift(e.pointerId)
window.addEventListener('blur', () => {
  for (const id of live.keys()) lift(id)
})
window.addEventListener('resize', () => {
  stage.resize()
  dirty = true
})
choose(0)
level()
function tick(now) {
  requestAnimationFrame(tick)
  if (!dirty && !playing && !live.size) return
  const t = Math.max(0, Math.min(piece.duration, clock()))
  if (playing && !menu && now - lastMove > 3300) body.classList.add('idle')
  seek.value = t
  seek.style.setProperty('--pos', (100 * t) / piece.duration + '%')
  $('elapsed').textContent = format(t)
  updateMarkings(t)
  seek.setAttribute('aria-valuetext', format(t))
  const at = preview ? 0.164 : t
  stage.frame(played, at, playing ? t : live.size ? now / 1000 : at, live.values())
  dirty = false
}
requestAnimationFrame(tick)
