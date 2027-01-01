import { handPoses } from './src/hands.js'
import { black, keyX } from './src/score.js'
import { perform } from './src/performance.js'
import { chromium } from 'playwright-core'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { mkdirSync, readFileSync } from 'node:fs'
import { build } from 'esbuild'
import { zipSync, strToU8 } from 'fflate'
import { writeMidi } from 'midi-file'
import assert from 'node:assert/strict'

const note = (pitch, extra = '', staff = 1, beats = 1) =>
  `<note>${extra}<pitch><step>${pitch[0]}</step><octave>${pitch[1]}</octave></pitch><duration>${beats * 4}</duration><staff>${staff}</staff></note>`
const xml = (
  measures,
  title = 'Étude &amp; &lt;Test&gt;',
) => `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE score-partwise PUBLIC "-//Recordare//DTD MusicXML 4.0 Partwise//EN" "http://www.musicxml.org/dtds/partwise.dtd">
<score-partwise version="4.0"><work><work-title>${title}</work-title></work>
<identification><creator type="composer">Studio test</creator></identification>
<part-list><score-part id="P1"><part-name>Piano</part-name></score-part></part-list>
<part id="P1">${measures}</part></score-partwise>`
const score = xml(`<measure number="1">
  <attributes><divisions>4</divisions><staves>2</staves></attributes>
  <direction><sound tempo="60" damper-pedal="yes"/></direction>
  ${note('C5', '<tie type="start"/>', 1, 2)}
  ${note('E5', '<chord/>', 1, 1)}
  <backup><duration>8</duration></backup>
  ${note('A2', '', 2, 2)}
</measure><measure number="2">
  <direction><sound tempo="120" damper-pedal="no"/></direction>
  ${note('C5', '<tie type="stop"/>')}
  <forward><duration>4</duration></forward>
  ${note('G5')}
</measure>`)
const repeated = xml(
  `<measure><attributes><divisions>4</divisions></attributes>
  <barline location="left"><repeat direction="forward"/></barline>${note('E4')}</measure>
  <measure><barline location="left"><ending type="start" number="1"/></barline>${note('D4')}<barline><ending type="stop" number="1"/><repeat direction="backward"/></barline></measure>
  <measure><barline location="left"><ending type="start" number="2"/></barline>${note('E4')}<barline><ending type="stop" number="2"/></barline></measure>`,
  'Right hand exercise',
)
const dense = xml(
  '<measure><attributes><divisions>4</divisions></attributes>' +
    ['A0', 'C1', 'C2', 'C3', 'C4', 'D4', 'E4', 'F4', 'G4', 'C5', 'C6', 'C7', 'C8']
      .map((p, i) => note(p, i ? '<chord/>' : ''))
      .join('') +
    '</measure>',
  'Wide chord',
)
const mxl = Buffer.from(
  zipSync({
    'META-INF/container.xml': strToU8(
      '<container><rootfiles><rootfile full-path="scores/main.musicxml"/></rootfiles></container>',
    ),
    'scores/main.musicxml': strToU8(score),
    'other.xml': strToU8('<not-a-score/>'),
  }),
)
const midi = Buffer.from(
  writeMidi({
    header: { format: 1, ticksPerBeat: 480, numTracks: 2 },
    tracks: [
      [
        {
          deltaTime: 0,
          type: 'timeSignature',
          numerator: 6,
          denominator: 8,
          metronome: 36,
          thirtyseconds: 8,
        },
        { deltaTime: 0, type: 'setTempo', microsecondsPerBeat: 1000000 },
        { deltaTime: 480, type: 'setTempo', microsecondsPerBeat: 500000 },
        { deltaTime: 960, type: 'endOfTrack' },
      ],
      [
        { deltaTime: 0, type: 'controller', controllerType: 64, value: 127, channel: 0 },
        { deltaTime: 0, type: 'noteOn', noteNumber: 60, velocity: 80, channel: 0 },
        { deltaTime: 960, type: 'noteOff', noteNumber: 60, velocity: 0, channel: 0 },
        { deltaTime: 480, type: 'controller', controllerType: 64, value: 0, channel: 0 },
        { deltaTime: 0, type: 'endOfTrack' },
      ],
    ],
  }),
)
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--mute-audio', '--enable-unsafe-swiftshader'],
})
mkdirSync('.test', { recursive: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push('External request ' + r.url())
  })
  await page.goto(pathToFileURL(resolve('index.html')).href)
  const bundle = await build({
    stdin: {
      contents: "import {importScore} from './src/import.js';window.read=importScore",
      resolveDir: process.cwd(),
    },
    bundle: true,
    write: false,
  })
  await page.addScriptTag({ content: bundle.outputFiles[0].text })
  const read = (name, data) =>
    page.evaluate(
      ({ name, b }) =>
        window.read(new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], name)),
      { name, b: Buffer.from(data).toString('base64') },
    )
  // A piano direction can follow the treble voice in the XML while taking
  // effect at the start of both staves. Keep pickup length and meter changes.
  const attr = (beats, unit) =>
    `<attributes><divisions>4</divisions><time><beats>${beats}</beats><beat-type>${unit}</beat-type></time></attributes>`
  const dir = (content, off = 0, staff = 1) =>
    `<direction><direction-type>${content}</direction-type><offset>${off}</offset><staff>${staff}</staff></direction>`
  const dyn = (level, off = 0, staff = 1) =>
    dir('<dynamics><' + level + '/></dynamics>', off, staff)
  const wedge = (type, off = 0) => dir('<wedge type="' + type + '"/>', off, 2)
  const run = (count, staff = 1) => note(staff === 1 ? 'D5' : 'D3', '', staff, 0.5).repeat(count)
  const study = xml(`<measure number="0" implicit="yes">${attr(3, 4)}
    <sound tempo="60"/>${note('A4', '', 1, 0.5)}</measure>
    <measure number="1">${run(6)}<backup><duration>12</duration></backup>
    ${dyn('p', 0, 2)}${wedge('crescendo')}${run(6, 2)}</measure>
    <measure number="2">${attr(6, 8)}${wedge('stop')}${dyn('f')}${wedge('diminuendo')}${run(6)}</measure>
    <measure number="3">${dyn('pp')}${attr('3+2', 8)}${run(2)}</measure>
    <measure number="4"><attributes><time><beats>2</beats><beat-type>4</beat-type><beats>3</beats><beat-type>8</beat-type></time></attributes>
    <note><rest measure="yes"/><type>whole</type></note></measure>
    <measure number="5">${attr(2, 2)}${run(1)}</measure>`)
  const studyPiece = await read('expression.musicxml', study)
  assert.deepEqual(
    studyPiece.measures.map((b) => b.meter),
    ['3/4', '3/4', '6/8', '3+2/8', '2/4 + 3/8', '2/2'],
  )
  assert.deepEqual(
    studyPiece.measures.map((b) => +b.at.toFixed(3)),
    [0.1, 0.6, 3.6, 6.6, 9.1, 12.6],
  )
  const rising = studyPiece.events.slice(1, 13),
    falling = studyPiece.events.slice(13, 19)
  assert.equal(rising[0].v, 0.43)
  for (let i = 0; i < 6; i++) {
    assert.equal(rising[2 * i].v, rising[2 * i + 1].v)
    if (i) assert.ok(rising[2 * i].v > rising[2 * i - 2].v && falling[i].v < falling[i - 1].v)
  }
  assert.equal(falling[0].v, 0.72)
  assert.equal(studyPiece.events.at(-1).v, 0.35)
  // A split measure changes meter and tempo partway through a voice.
  // The continuation moves to the other staff without a second attack.
  const split = await read(
    'split.xml',
    xml(`
    <measure number="7">${attr(4, 4)}<sound tempo="60"/>${run(8)}</measure>
    <measure number="8">${note('C4', '<tie type="start"/>', 1, 0.5)}
    ${attr(6, 8)}<attributes><clef number="2"><sign>G</sign><line>2</line></clef></attributes>
    <sound tempo="120"/>${note('C4', '<tie type="stop"/>', 2, 0.5)}${note('D4', '', 2, 0.5)}
    <backup><duration>6</duration></backup>${note('A2', '', 2, 1.5)}
    </measure><measure number="9">${run(6)}</measure>
    <measure number="10"><attributes><transpose number="2"><chromatic>-2</chromatic></transpose></attributes>
    ${note('G4')}${note('C3', '<chord/>', 2)}</measure>`),
  )
  assert.deepEqual(
    split.measures.map((m) => [m.number, m.meter, +m.at.toFixed(3)]),
    [
      ['7', '4/4', 0.1],
      ['8', '4/4', 4.1],
      ['8', '6/8', 4.6],
      ['9', '6/8', 5.1],
      ['10', '6/8', 6.6],
    ],
  )
  assert.deepEqual(
    split.events.slice(8, 11).map((e) => e.n),
    [60, 45, 62],
  )
  assert.equal(split.events[8].dur, 0.75 * 0.965)
  assert.deepEqual(
    split.events.slice(-2).map((e) => e.n),
    [67, 46],
  )
  const shaped = perform(studyPiece)
  assert.equal(shaped.duration, studyPiece.duration)
  assert.deepEqual(shaped.measures, studyPiece.measures)
  assert.equal(shaped.events[0].at, studyPiece.events[0].at)
  assert.ok(shaped.events.some((e, i) => Math.abs(e.at - studyPiece.events[i].at) > 0.002))
  assert.ok(
    shaped.events.every(
      (e, i) => e.dur > 0 && e.pedal >= e.at + e.dur && (!i || e.at >= shaped.events[i - 1].at),
    ),
  )
  assert.ok(shaped.events[2].v > shaped.events[1].v)
  const separate = await read(
    'staves.xml',
    xml(`<measure>${attr(2, 4)}${dyn('p')}${run(2)}
    <backup><duration>4</duration></backup>${dyn('ff', 0, 2)}${run(2, 2)}
    </measure><measure>${dyn('mf')}${run(1)}<backup><duration>2</duration></backup>${run(1, 2)}</measure>`),
  )
  assert.deepEqual(
    separate.events.map((e) => e.v),
    [0.43, 0.8, 0.43, 0.8, 0.63, 0.63],
  )
  const accents = await read(
    'accents.xml',
    xml(`<measure>${attr(4, 4)}
    ${dyn('p')}${dyn('sfz', 2)}${dyn('mf', 6)}${run(4)}
    ${note('C5', '<notations><articulations><strong-accent/><staccato/></articulations></notations>')}
    ${note('D5', '<notations><dynamics><pp/></dynamics></notations>')}</measure>`),
  )
  assert.deepEqual(
    accents.events.map((e) => e.v),
    [0.43, 0.85, 0.43, 0.63, 0.63 * 1.32, 0.35],
  )
  assert.equal(accents.events[4].dur, 0.3125)
  const fermata = '<notations><fermata/></notations>'
  const held = await read(
    'hold.xml',
    xml(`<measure>${attr(6, 8)}
    ${dir('<metronome><beat-unit>quarter</beat-unit><beat-unit-dot/><per-minute>40</per-minute></metronome>')}
    ${note('C4', fermata)}${note('G4', '<chord/>' + fermata)}${note('B4')}${note('D5')}</measure>
    <measure>${attr(4, 4)}${dir('<words>rit.</words>')}${run(8)}</measure>
    <measure>${dir('<words>a tempo</words>')}${run(2)}</measure>`),
  )
  assert.equal(held.tempos[0].bpm, 60)
  assert.equal(held.events[2].at, 1.6)
  assert.ok(held.events[11].at - held.events[10].at > 0.56)
  assert.equal(held.tempos.at(-1).bpm, 60)
  assert.ok(Math.abs(held.events.at(-1).at - held.events.at(-2).at - 0.5) < 1e-7)
  // Test the positions used by the renderer, after wrist separation.
  // Include a close accidental, overlapping registers and a fast return
  // to the bass. The first displayed frame can fall after the exact onset.
  const contacts = await read(
    'contact.musicxml',
    xml(
      '<measure><attributes><divisions>4</divisions><staves>2</staves></attributes><sound tempo="90"/>' +
        note('D5', '', 1, 0.25) +
        note('E5', '<chord/>', 1, 0.25).replace('</step>', '</step><alter>-1</alter>') +
        note('C5', '', 1, 0.25) +
        note('B4', '<chord/>', 2, 0.25) +
        note('C6', '', 2, 0.25) +
        note('C5', '', 1, 0.25) +
        note('D6', '', 2, 0.25) +
        note('E6', '', 2, 0.25) +
        note('C6', '', 2, 0.25) +
        note('C7', '<chord/>', 2, 0.25) +
        note('C2', '', 1, 0.25) +
        note('A5', '', 2, 0.25) +
        '</measure>',
    ),
  )
  for (const track of [contacts, perform(contacts)]) {
    for (const e of track.events) {
      for (const at of [e.at, Math.ceil(e.at * 30) / 30]) {
        const hand = handPoses(track, at, 3, 6.32)[e.hand]
        const finger = hand.shadow[1 + e.finger]
        assert.ok(finger && finger[5] > 0.98, 'Finger must press on the attack frame')
        assert.ok(
          Math.abs(finger[0] + 3 - e.x) < 0.05,
          'Wrist separation displaced an attacking finger',
        )
        assert.ok(finger[1] > 0 && finger[1] < 6.32 && (!black(e.n) || finger[1] > 6.32 * 0.348))
        const tip = e.finger * 16 + 12
        const worldX =
          hand.offset + hand.dir * (hand.co * hand.joints[tip] + hand.si * hand.joints[tip + 1])
        assert.ok(Math.abs(worldX + 3 - e.x) < 0.05, 'Rendered joint missed its key')
      }
    }
    assert.equal(track.events[0].hand, track.events[1].hand)
    assert.equal(Math.abs(track.events[0].finger - track.events[1].finger), 1)
    assert.ok(!track.approximate)
  }
  // Adjacent runs should not make the wrists take turns bouncing apart.
  // Sample past block boundaries, then seek back to the same pose.
  for (const pitches of [
    [60, 60],
    [60, 62, 62, 64],
  ]) {
    const events = Array.from({ length: 24 }, (_, i) => {
      const n = pitches[i % pitches.length]
      return { n, x: keyX(n), hand: i % 2, at: 0.1 + i * 0.12, v: 0.6, dur: 0.09 }
    })
    const piece = { events, imported: true }
    const seek = handPoses(piece, 1, 0, 6.32)
    let prev, velocity
    for (let frame = 6; frame <= 171; frame++) {
      const pair = handPoses(piece, frame / 60, 0, 6.32)
      const x = pair.map((p) => p.offset)
      assert.ok(x[1] - x[0] > 4.8)
      if (prev) {
        const v = x.map((value, h) => value - prev[h])
        if (velocity)
          assert.ok(
            v.every((value, h) => Math.abs(value - velocity[h]) < 0.12),
            'Abrupt wrist reversal',
          )
        velocity = v
      }
      prev = x
    }
    assert.deepEqual(handPoses(piece, 1, 0, 6.32), seek)
  }
  const drill = readFileSync('examples/crossover.musicxml', 'utf8')
  const exercise = await read('crossover.musicxml', drill)
  for (const track of [exercise, perform(exercise)]) {
    const reaches = track.events.filter((e) => e.over)
    assert.deepEqual(
      reaches.map((e) => [e.hand, e.n]),
      [
        [0, 79],
        [1, 43],
      ],
    )
    for (const e of reaches) {
      const pair = handPoses(track, e.at, 0, 6.32)
      assert.ok(pair[0].offset > pair[1].offset + 4)
      for (const direction of [-1, 1]) {
        let passed = false
        for (let f = 1; f <= 60; f++) {
          const hands = handPoses(track, e.at + (direction * f) / 60, 0, 6.32)
          const gap = hands[1].offset - hands[0].offset
          if (Math.abs(gap) < 1) {
            passed = true
            assert.ok(
              hands[e.hand].bz > hands[1 - e.hand].bz + 2.5,
              'Moving hand must clear the other wrist',
            )
            assert.ok(
              hands[e.hand].shadow.slice(1).every((pt) => pt[2] > 3),
              'Lift every finger',
            )
          }
          if (f === 60) assert.ok(gap > 4.8 && passed, 'Return to uncrossed position')
        }
      }
    }
    for (const e of track.events) {
      const hand = handPoses(track, Math.ceil(e.at * 30) / 30, 0, 6.32)[e.hand]
      const pad = hand.shadow[e.finger + 1]
      assert.ok(
        pad[5] > 0.98 && Math.abs(pad[0] - e.x) < 0.05 && pad[2] < 0.3,
        'Land on the played key',
      )
    }
  }
  const fast = await read('fast.musicxml', drill.replace('tempo="96"', 'tempo="240"'))
  assert.ok(!fast.events.some((e) => e.over), 'Skip a crossing without time to get there and back')
  const parsed = await read('test.musicxml', score)
  assert.equal(parsed.title, 'Étude & <Test>')
  assert.equal(parsed.events.length, 4)
  assert.equal(parsed.events[0].dur, 2.5 * 0.965)
  assert.equal(parsed.events[1].pedal, 2.1)
  assert.equal(parsed.events[2].hand, 0)
  assert.equal(parsed.events[3].at, 3.1)
  assert.deepEqual((await read('packed.mxl', mxl)).events, parsed.events)
  assert.deepEqual(
    (await read('repeat.xml', repeated)).events.map((e) => e.n),
    [64, 62, 64, 64],
  )
  const song = await read('pedal.mid', midi)
  assert.equal(perform(song), song)
  assert.equal(song.measures[0].meter, '6/8')
  assert.equal(song.events[0].dur, 1.5)
  assert.equal(song.events[0].pedal, 2.1)
  assert.equal(song.events[0].v, 80 / 127)
  assert.equal((await read('many.xml', dense)).events.length, 13)
  const name = page.locator('#name')
  const input = page.locator('#files')
  const sample = async (label) => {
    await page.waitForTimeout(200)
    await page.screenshot({ path: '.test/' + label + '.png' })
  }
  await sample('import-desktop')
  const picker = page.waitForEvent('filechooser')
  await page.click('#import')
  await (
    await picker
  ).setFiles({ name: 'test.mxl', mimeType: 'application/octet-stream', buffer: mxl })
  await page.waitForFunction(
    () => document.querySelector('#name').textContent === 'Étude & <Test>',
    null,
    { timeout: 2500 },
  )
  await sample('import-score')
  await page.click('#speed')
  assert.equal(await page.locator('#expression').getAttribute('aria-pressed'), 'true')
  await page.click('#expression')
  await page.click('#speed')
  assert.equal(await page.locator('#expression').getAttribute('aria-pressed'), 'false')
  await page.click('#expression')
  await page.click('#play')
  await page.waitForTimeout(700)
  await page.click('#play')
  assert.ok(+(await page.locator('#seek').inputValue()) > 0.5)
  await input.setInputFiles({
    name: 'bad.xml',
    buffer: Buffer.from('<xml>'),
    mimeType: 'application/xml',
  })
  await page.waitForSelector('#status.problem', { timeout: 2000 })
  assert.equal(await name.textContent(), 'Étude & <Test>')
  const drop = await page.evaluateHandle(
    (b) => {
      const transfer = new DataTransfer()
      transfer.items.add(
        new File([new Uint8Array(b)], 'A very long imported name with <img> & notation.mid'),
      )
      return transfer
    },
    [...midi],
  )
  await page.dispatchEvent('body', 'dragover', { dataTransfer: drop })
  await sample('import-drop')
  await page.dispatchEvent('body', 'drop', { dataTransfer: drop })
  await page.waitForFunction(
    () => document.querySelector('#name').textContent.startsWith('A very long'),
    null,
    { timeout: 2500 },
  )
  await page.setViewportSize({ width: 390, height: 844 })
  await sample('import-mobile')
  await page.click('#title')
  assert.equal(await page.locator('#pieces img').count(), 0)
  assert.equal(await page.locator('#status').isVisible(), false)
  await sample('import-menu')
  await page.click('#title')
  await input.setInputFiles(
    [repeated, dense].map((s, i) => ({
      name: i + '.xml',
      buffer: Buffer.from(s),
      mimeType: 'application/xml',
    })),
  )
  await page.waitForFunction(
    () => document.querySelector('#name').textContent === 'Right hand exercise',
    null,
    { timeout: 2500 },
  )
  await page.click('#next')
  await sample('import-dense')
  assert.equal(await name.textContent(), 'Wide chord')
  await input.setInputFiles({
    name: 'print.pdf',
    buffer: Buffer.from('%PDF'),
    mimeType: 'application/pdf',
  })
  await page.waitForSelector('#status.problem', { timeout: 2000 })
  assert.match(await page.locator('#status').textContent(), /incomplete/)
  await input.setInputFiles({
    name: 'scan.pdf',
    buffer: Buffer.from('%PDF-1.6 test input for the page selector'),
    mimeType: 'application/pdf',
  })
  await page.waitForSelector('#scan[open]')
  await page.fill('#pages', '0abc')
  await page.click('#scanStart')
  assert.match(await page.textContent('#scanStep'), /page/i)
  await page.keyboard.press('Escape')
  assert.equal(await name.textContent(), 'Wide chord')
  assert.ok(!(await page.isVisible('#scan')))
  if (process.argv[2]) {
    await page.setViewportSize({ width: 1440, height: 900 })
    await input.setInputFiles(process.argv[2])
    await page.waitForFunction(
      () => document.querySelector('#name').textContent !== 'Wide chord',
      null,
      { timeout: 3000 },
    )
    await page.locator('#seek').fill('75.11')
    await page.click('#play')
    await page.waitForTimeout(1200)
    assert.ok(Number(await page.locator('#seek').inputValue()) > 76)
    await sample('import-full')
    console.log(
      await page.locator('#duration').textContent(),
      await page.locator('#status').textContent(),
    )
  }
  await page.setViewportSize({ width: 390, height: 844 })
  const broken = xml(
    `<measure number="12">${note('G4')}${dir('<words>D.S. al Coda</words>')}</measure>`,
    'Missing sign',
  )
  await input.setInputFiles({
    name: 'missing.xml',
    mimeType: 'application/xml',
    buffer: Buffer.from(broken),
  })
  await page.waitForSelector('#review', { timeout: 2500 })
  assert.match(await page.textContent('#status'), /Bar 12.*Missing Segno/)
  await sample('navigation-mobile')
  await page.click('#review', { timeout: 3000 })
  await page.waitForSelector('#warnings[open]')
  assert.match(await page.textContent('#warningList'), /Bar 12.*Missing Segno/)
  await sample('navigation-review')
  await page.click('#warningList button')
  assert.ok(await page.isHidden('#warnings'))
  await page.click('#previous')
  assert.ok(await page.isHidden('#review'))
  const jumps = xml(
    [
      dir('<segno/>'),
      dir('<words>To Coda</words>'),
      dir('<words>D.S. al Coda</words>'),
      '',
      dir('<coda/>'),
    ]
      .map((d, i) => `<measure number="${i + 1}">${attr(1, 4)}${d}${note('D4')}</measure>`)
      .join(''),
    'Coda check',
  )
  await input.setInputFiles({
    name: 'order.xml',
    mimeType: 'application/xml',
    buffer: Buffer.from(jumps),
  })
  await page.waitForSelector('#review.valid')
  await page.click('#review')
  assert.equal(await page.locator('#sections button').count(), 3)
  await sample('navigation-order')
  await page.locator('#sections button').last().click()
  await page.waitForFunction(
    () => document.querySelector('.instrument').textContent.includes('Bar 5'),
    null,
    { timeout: 2500 },
  )
  assert.ok(Math.abs(Number(await page.locator('#seek').inputValue()) - 3.225) < 0.011)
  assert.deepEqual(errors, [])
  console.log(
    'Verified local MusicXML, MXL and MIDI import, repeats, timing, drop, playback and error recovery.',
  )
} finally {
  await browser.close()
}
