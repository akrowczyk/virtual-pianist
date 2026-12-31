import { checkScanTiming } from './scan-timing.js'
import { DOMParser } from '@xmldom/xmldom'
import { readScore } from './src/musicxml.js'
import { reconcile } from './reconcile.js'
import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
import assert from 'node:assert/strict'
import { PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib'
import { graphicCover, staffLayout, stripFingerings } from './score-pdf.js'

const doc = await PDFDocument.create()
const context = doc.context
const stream = (data, dict) => context.register(context.flateStream(data, dict))
const font = (BaseFont) => ({
  BaseFont,
  ToUnicode: stream(
    '1 beginbfrange\n<0010> <0014> [<0031> <0032> <0033> <0034> <0035>]\nendbfrange',
  ),
})
const digit = (code, size = 40, face = 'R') =>
  'BT\n/' + face + ' ' + size + ' Tf\n1 0 0 -1 -9.5 0 Tm\n<00' + code + '> Tj\nET\n'
const fingers = [10, 11, 12, 13, 14]
  .map((c) => digit(c))
  .join('')
  .repeat(5)
const stacked = (digit(12, 35) + digit(13, 35)).repeat(2)
const music = digit(12, 44, 'I') + digit(12, 100, 'M') + digit(12, 30).repeat(16)
const page = (data, withMusic = true) => {
  const p = doc.addPage([600, 800])
  const Font = { R: font('FreeSerif'), I: font('FreeSerifItalic') }
  if (withMusic) Font.M = { BaseFont: 'MScore' }
  p.node.set(
    PDFName.of('Resources'),
    context.obj({ Font, XObject: { X0: stream('x', { Subtype: 'Image' }) } }),
  )
  p.node.set(PDFName.of('Contents'), stream(data))
  return p
}
const score = page(fingers + stacked + music)
assert.equal(stripFingerings(score), 29)
assert.equal(
  Buffer.from(decodePDFRawStream(score.node.Contents()).decode()).toString().trim(),
  music.trim(),
)
assert.equal(stripFingerings(score), 0)
assert.equal(stripFingerings(page(fingers, false)), 0)
assert.equal(stripFingerings(page(music)), 0)
assert.equal(graphicCover(page('250 0 0 440 175 180 cm\n/X0 Do', false)), true)
assert.equal(graphicCover(page('600 0 0 800 0 0 cm\n/X0 Do', false)), false)
assert.equal(graphicCover(page('250 0 0 440 175 180 cm\n/X0 Do')), false)
console.log('Verified fingering removal, preserved triplets, music glyphs and page selection.')

// One synthetic grand staff. A missed switch to treble on the lower
// staff changes a written F5 to A3. The printed meter is on both staves.
const symbol = (code, x, y, size = 16) =>
  'BT /M ' + size + ' Tf 1 0 0 1 ' + x + ' ' + y + ' Tm <00' + code + '> Tj ET\n'
const engraved = page(
  '10 700 m 10 650 l 210 700 m 210 650 l\n' +
    symbol('01', 13, 688) +
    symbol('02', 13, 646) +
    [700, 650].map((y) => symbol('03', 24, y - 4) + symbol('04', 24, y - 12)).join('') +
    symbol('01', 115, 638, 13) +
    symbol('05', 130, 650),
)
const musicFont = engraved.node.Resources().lookup(PDFName.of('Font')).lookup(PDFName.of('M'))
musicFont.set(
  PDFName.of('ToUnicode'),
  stream(
    '5 beginbfchar\n<0001> <E050>\n<0002> <E062>\n<0003> <E086>\n<0004> <E088>\n<0005> <E0A4>\nendbfchar',
  ),
)
const layout = staffLayout(engraved)
assert.equal(layout.length, 1)
const raw = Buffer.from(
  zipSync({
    'score.xml': strToU8(`<score-partwise><part id="P1"><measure width="500"><attributes>
<key><fifths>0</fifths></key><time><beats>4</beats><beat-type>4</beat-type></time>
<staves>2</staves><clef number="2"><sign>F</sign><line>4</line></clef></attributes>
<note default-x="300"><pitch><step>A</step><octave>3</octave></pitch><duration>1</duration><staff>2</staff></note>
</measure></part></score-partwise>`),
  }),
)
const fix = (layout) => strFromU8(unzipSync(reconcile(raw, [layout]))['score.xml'])
assert.match(fix(layout), /<beats>6<\/beats><beat-type>8<\/beat-type>/)
assert.match(fix(layout), /<step>F<\/step><octave>5<\/octave>/)
assert.equal(reconcile(raw, [layout, layout]), raw)
layout[0].heads[0].y -= 2
layout[0].meters[1] = []
assert.equal(reconcile(raw, [layout]), raw)
console.log('Verified clef and meter corrections and ambiguous layout fallback.')

// Verify a touching pair at the top of a chord. Removing the extra
// printed head must completely disable the recovery.
const chord = Buffer.from(
  zipSync({
    'score.xml': strToU8(`<score-partwise><part id="P1"><measure width="500">
<attributes><key><fifths>0</fifths></key><staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef></attributes>
${['F4', 'A4', 'E5'].map(([step, octave], i) => `<note default-x="300">${i ? '<chord/>' : ''}<pitch><step>${step}</step><octave>${octave}</octave></pitch><duration>1</duration><voice>1</voice><stem>down</stem><staff>1</staff></note>`).join('')}
</measure></part></score-partwise>`),
  }),
)
layout[0].heads = [
  [130, 686],
  [130, 690],
  [125.28, 698],
  [130, 700],
].map(([x, y]) => ({ code: 0xe0a4, x, y }))
const result = strFromU8(unzipSync(reconcile(chord, [layout]))['score.xml'])
assert.match(result, /<step>F<\/step><octave>5<\/octave>/)
layout[0].heads.pop()
assert.equal(reconcile(chord, [layout]), chord)

// A beamed passage starts with a missed triplet. The resulting overlap
// is exactly three divisions, even though the next voice starts on time.
const groupNote = (
  x,
  beam,
  triplet = false,
) => `<note default-x="${x}"><pitch><step>C</step><octave>5</octave></pitch><duration>${triplet ? 2 : 3}</duration>
${triplet ? '<time-modification><actual-notes>3</actual-notes><normal-notes>2</normal-notes></time-modification>' : ''}
<stem>up</stem><staff>1</staff><beam number="1">${beam}</beam></note>`
const overlap = Buffer.from(
  zipSync({
    'score.xml': strToU8(`<score-partwise><part id="P1"><measure width="500">
<attributes><staves>2</staves></attributes>
${groupNote(10, 'begin')}${groupNote(40, 'continue')}${groupNote(70, 'continue')}
${groupNote(100, 'continue', true)}${groupNote(130, 'continue', true)}${groupNote(160, 'end', true)}
<backup><duration>15</duration></backup><forward><duration>12</duration></forward>
${groupNote(190, 'begin', true)}</measure></part></score-partwise>`),
  }),
)
layout[0].triplets = [
  { x: 26, y: 703 },
  { x: 62, y: 703 },
]
const repaired = strFromU8(unzipSync(reconcile(overlap, [layout]))['score.xml'])
assert.match(repaired, /<backup><duration>12<\/duration>/)
assert.equal((repaired.match(/<actual-notes>3/g) || []).length, 7)
layout[0].triplets.shift()
assert.equal(reconcile(overlap, [layout]), overlap)
console.log('Verified touching chord heads and printed triplets across a voice change.')

// A tie at a system break needs evidence on both sides. Preserve
// written tempo directions and recover a missing one at a nearby onset.
const edge = (
  x,
  type,
) => `<measure width="500"><print new-system="yes"/><attributes><staves>2</staves></attributes>
<note default-x="${x}"><pitch><step>F</step><octave>4</octave></pitch><duration>3</duration><tie type="${type}"/><staff>1</staff></note>
<note default-x="${x}"><chord/><pitch><step>F</step><octave>5</octave></pitch><duration>3</duration><staff>1</staff></note></measure>`
const tied = zipSync({
  'score.xml': strToU8(
    '<score-partwise><part id="p">' +
      edge(450, 'start') +
      edge(60, 'stop') +
      '</part></score-partwise>',
  ),
})
const rows = [
  { ...layout[0], arcs: [{ x: 196, end: 210, y: 701.6, bend: 2 }] },
  {
    ...layout[0],
    arcs: [{ x: 27, end: 34, y: 701.6, bend: 2 }],
    tempos: [{ x: 34, text: 'rit.' }],
  },
]
const tiesXml = () => strFromU8(unzipSync(reconcile(tied, [rows]))['score.xml'])
assert.equal((tiesXml().match(/<tie type/g) || []).length, 4)
assert.match(tiesXml(), /<words>rit\.<\/words>/)
rows[1].arcs = []
assert.equal((tiesXml().match(/<tie type/g) || []).length, 2)

// End-to-end vector recovery on a synthetic four-bar layout. The XML
// contains no directions until the helper reads the printed symbols.
const printed = page(
  [10, 110, 210, 310, 410].map((x) => x + ' 700 m ' + x + ' 650 l\n').join('') +
    symbol('01', 13, 688) +
    symbol('02', 13, 646) +
    symbol('06', 16, 712) +
    symbol('07', 312, 713) +
    'BT /R 10 Tf 1 0 0 1 168 711 Tm <0054> Tj <006F> Tj <0020> Tj <0043> Tj <006F> Tj <0064> Tj <0061> Tj ET\n' +
    'BT /R 10 Tf 1 0 0 1 255 621 Tm <0044> Tj <002E> Tj <0053> Tj <002E> Tj <0020> Tj <0061> Tj <006C> Tj <0020> Tj <0043> Tj <006F> Tj <0064> Tj <0061> Tj ET\n',
)
const faces = printed.node.Resources().lookup(PDFName.of('Font'))
faces
  .lookup(PDFName.of('M'))
  .set(
    PDFName.of('ToUnicode'),
    stream('4 beginbfchar\n<0001> <E050>\n<0002> <E062>\n<0006> <E047>\n<0007> <E048>\nendbfchar'),
  )
faces
  .lookup(PDFName.of('R'))
  .set(PDFName.of('ToUnicode'), stream('1 beginbfrange\n<0020> <007E> <0020>\nendbfrange'))
const systems = staffLayout(printed)
assert.deepEqual(
  systems[0].navigation.map((m) => m.kind),
  ['segno', 'coda', 'tocoda', 'ds'],
)
const blank = zipSync({
  'score.xml': strToU8(
    '<score-partwise><part id="P">' +
      [1, 2, 3, 4]
        .map(
          (i) =>
            `<measure width="250" number="${i}"><attributes><staves>2</staves></attributes><note default-x="90"><pitch><step>E</step><octave>4</octave></pitch><duration>1</duration><staff>1</staff></note></measure>`,
        )
        .join('') +
      '</part></score-partwise>',
  ),
})
const recovered = () => {
  const xml = strFromU8(unzipSync(reconcile(blank, [systems]))['score.xml'])
  return readScore(new DOMParser().parseFromString(xml, 'application/xml').documentElement)
}
assert.deepEqual(
  recovered().measures.map((m) => Number(m.number)),
  [1, 2, 3, 1, 2, 4],
)
systems[0].navigation = systems[0].navigation.filter((m) => m.kind !== 'coda')
assert.match(recovered().warnings[0], /Bar 2.*Missing Coda/)
console.log('Verified printed D.S. al Coda and a missing PDF destination.')

// Raster recognition fixtures contain only synthetic, repeated test pitches.
{
  const scan = (body, systems = '1', credits = '') =>
    Buffer.from(
      zipSync({
        'score.xml': strToU8(
          '<score-partwise><identification><encoding><software>Audiveris 5</software></encoding><miscellaneous><miscellaneous-field name="source-sheet-1">' +
            systems +
            '</miscellaneous-field></miscellaneous></identification><defaults><page-layout><page-width>1000</page-width></page-layout></defaults>' +
            credits +
            '<part id="P1">' +
            body +
            '</part></score-partwise>',
        ),
      }),
    )
  const read = (b) =>
    readScore(
      new DOMParser().parseFromString(strFromU8(unzipSync(b)['score.xml']), 'application/xml')
        .documentElement,
    )
  const meter = (n) => '<time><beats>' + n + '</beats><beat-type>4</beat-type></time>'
  const initial =
    '<attributes><divisions>4</divisions>' +
    meter(4) +
    '<staves>2</staves><clef number="1"><sign>G</sign><line>2</line></clef><clef number="2"><sign>F</sign><line>4</line></clef></attributes>'
  const bar = (i, notes, extra = '') =>
    '<measure number="' + i + '" width="240">' + extra + notes + '</measure>'
  const backup = (d) => '<backup><duration>' + d + '</duration></backup>'
  const list = (count, f) => Array.from({ length: count }, (_, i) => f(i)).join('')
  const n = (s, x, d, extra = '', beams = 1) =>
    '<note default-x="' +
    x +
    '">' +
    extra +
    '<pitch><step>' +
    (s === 1 ? 'B' : 'D') +
    '</step><octave>' +
    (s === 1 ? 4 : 3) +
    '</octave></pitch><duration>' +
    d +
    '</duration><voice>' +
    s +
    '</voice><type>' +
    { 1: '16th', 2: 'eighth', 6: 'quarter', 8: 'half' }[d] +
    '</type>' +
    (d === 6 ? '<dot/>' : '') +
    '<staff>' +
    s +
    '</staff>' +
    list(beams, (j) => '<beam number="' + (j + 1) + '">continue</beam>') +
    '</note>'
  const pair = (count, wrong = -1) =>
    list(count, (i) => n(1, 10 + i * 10, 1)) +
    backup(count) +
    list(count, (i) => n(2, 10 + i * 10, i === wrong ? 2 : 1))
  const start = bar(1, pair(16), initial)
  const end = bar(3, pair(16), '<attributes>' + meter(4) + '</attributes>')
  const fix = (b, omr) => checkScanTiming([b], omr)[0]
  const short = read(fix(scan(start + bar(2, pair(12)) + end)))
  assert.equal(short.measures[2].at, 7)
  assert.match(short.warnings[0], /Bar 2.*shorter/)
  const long = read(fix(scan(start + bar(2, pair(16, 7)) + end)))
  assert.equal(long.measures[2].at, 8)
  assert.match(long.warnings[0], /Bar 2.*beamed/)
  const untouched = scan(start + bar(2, pair(16)) + end)
  assert.equal(fix(untouched), untouched)
  const legit = scan(start + bar(2, pair(12)) + bar(3, pair(16)))
  assert.equal(fix(legit), legit)
  assert.equal(read(legit).measures[2].at, 8)

  const project = (num, heads) =>
    zipSync({
      'sheet#1/sheet#1.xml': strToU8(
        '<sheet><system id="1"><staff id="1"/><staff id="2"/>' +
          list(num, (i) => '<stack left="' + 240 * i + '" right="' + (240 * i + 240) + '"/>') +
          heads +
          '</system></sheet>',
      ),
    })
  const head = (s, x, p, shape = 'BLACK', g = 0.3) =>
    '<head pitch="' +
    p +
    '" shape="NOTEHEAD_' +
    shape +
    '" grade="' +
    g +
    '" staff="' +
    s +
    '"><bounds x="' +
    x +
    '"/></head>'
  const spaces = (s, g) => [-3, -1, 1, 3].map((p) => head(s, 250, p, 'VOID', g)).join('')
  const chord = (s) => list(4, (i) => n(s, 10, 8, i ? '<chord/>' : '', 0))
  const stacked = scan(
    start +
      bar(
        2,
        chord(1) +
          list(6, (i) => n(1, 40 + i * 30, 1, '', 2)) +
          backup(14) +
          chord(2) +
          n(2, 40, 6, '', 0),
      ) +
      end,
  )
  assert.equal(fix(stacked, project(3, spaces(1, 0.9) + spaces(2, 0.9))), stacked)
  const fast = read(fix(stacked, project(3, spaces(1, 0.3) + spaces(2, 0.3))))
  assert.equal(fast.measures[1].meter, '3/8')
  assert.equal(fast.measures[2].at, 5.5)
  assert.equal(fast.notes.filter((n) => n.at >= 4 && n.at < 5.5).length, 7)

  const clipped = scan(
    start + bar(2, pair(16)) + end + bar(4, pair(20), '<attributes>' + meter(5) + '</attributes>'),
  )
  const run = (offset, changed = false) =>
    [1, 2]
      .map((s) =>
        list(20, (i) => head(s, offset + 10 + i * 10, changed && s === 2 && i === 19 ? 1 : 0)),
      )
      .join('')
  const recovered = read(fix(clipped, project(4, run(240) + run(720))))
  assert.equal(recovered.measures[1].meter, '5/4')
  assert.equal(recovered.measures[2].at, 9)
  const different = read(fix(clipped, project(4, run(240, true) + run(720))))
  assert.equal(different.measures[1].meter, '4/4')
  assert.match(different.warnings[0], /missing notes/)

  const overlap = bar(2, pair(16) + backup(2) + n(2, 180, 2).replace('<voice>2', '<voice>3'))
  assert.match(read(scan(start + overlap + end)).warnings[0], /voices overlap/)
  assert.match(
    read(scan(start + bar(2, n(1, 10, 8) + n(1, 100, 8)) + end)).warnings[0],
    /one staff/,
  )
  const falseRest =
    '<note default-x="144"><rest/><duration>4</duration><voice>2</voice><staff>2</staff></note>'
  const beamed =
    list(8, (i) => n(1, 10 + 20 * i, 2)) +
    backup(16) +
    list(7, (i) => n(2, 10 + 20 * i, 2)) +
    falseRest
  const interrupted = scan(start + bar(2, beamed + n(2, 150, 2).replace('continue', 'end')) + end)
  assert.equal(read(fix(interrupted)).measures[2].at, 8)
  const noEnd = scan(start + bar(2, beamed + n(2, 150, 2)) + end)
  assert.equal(fix(noEnd), noEnd)

  const continuation =
    bar(1, pair(16), '<print/>' + initial) +
    [2, 3].map((i) => bar(i, pair(16), '<print new-system="yes"/>')).join('')
  const labels = [3, 4]
    .map(
      (i) => '<credit><credit-words font-size="8" default-x="80">' + i + '</credit-words></credit>',
    )
    .join('')
  const joined = checkScanTiming([scan(start), scan(continuation, '2 3 4', labels)])
  assert.equal(joined.length, 1)
  assert.deepEqual(
    read(joined[0]).measures.map((m) => m.number),
    ['1', '2', '3', '4'],
  )
  assert.equal(checkScanTiming([scan(start), scan(continuation, '2 3 4')]).length, 2)
  assert.equal(checkScanTiming([scan(start), scan(continuation, '3 4 5', labels)]).length, 2)
  console.log('Verified scan timing, clipped runs, ambiguous chords and movement boundaries.')
}
