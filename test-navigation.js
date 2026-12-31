import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { DOMParser } from '@xmldom/xmldom'
import { readScore } from './src/musicxml.js'
const parse = (xml) =>
  readScore(new DOMParser().parseFromString(xml, 'application/xml').documentElement)
const words = (s) =>
  '<direction><direction-type><words>' + s + '</words></direction-type></direction>'
const sign = (s) => '<direction><direction-type><' + s + '/></direction-type></direction>'
const sound = (attrs) => '<sound ' + attrs + '/>'
const start = '<barline location="left"><repeat direction="forward"/></barline>'
const end = (attrs = '') =>
  '<barline location="right"><repeat direction="backward" ' + attrs + '/></barline>'
const ending = (n) =>
  '<barline location="left"><ending number="' +
  n +
  '" type="start"/></barline><barline><ending number="' +
  n +
  '" type="stop"/></barline>'
const note = (step = 'C', staff = 1) =>
  '<note><pitch><step>' +
  step +
  '</step><octave>4</octave></pitch><duration>1</duration><staff>' +
  staff +
  '</staff></note>'
const score = (bars) =>
  parse(
    '<score-partwise><part id="P">' +
      bars
        .map((content, i) => '<measure number="' + (i + 1) + '">' + content + '</measure>')
        .join('') +
      '</part></score-partwise>',
  )
function test(marks, route, problem) {
  const data = score(marks.map((m) => m + note()))
  assert.deepEqual(
    data.measures.map((m) => +m.number),
    route,
    JSON.stringify(marks),
  )
  assert.equal(data.notes.length, route.length)
  if (problem) assert.match(data.warnings.join(' '), problem)
  else assert.deepEqual(data.warnings, [])
  return data
}
test(['', words('Fine'), '', words('D.C. al Fine')], [1, 2, 3, 4, 1, 2])
test(
  [sign('segno'), words('To Coda'), words('D.S. al Coda'), '', sign('coda'), ''],
  [1, 2, 3, 1, 2, 5, 6],
)
test(
  ['', words('𝄋'), words('To 𝄌'), words('Dal Segno alla Coda'), words('Coda')],
  [1, 2, 3, 4, 2, 3, 5],
)
test(
  ['', sound('segno="start"'), sound('fine="yes"'), sound('dalsegno="start"')],
  [1, 2, 3, 4, 2, 3],
)
test(
  ['', sound('tocoda="tail"'), sound('dacapo="yes"'), sound('coda="other"'), sound('coda="tail"')],
  [1, 2, 3, 1, 2, 5],
)
test(['', sound('dacapo="yes"'), ''], [1, 2, 1, 2, 3])
test([sound('segno="B"'), sound('segno="A"'), sound('dalsegno="A"')], [1, 2, 3, 2, 3])
test(
  [
    sign('segno'),
    '<direction><direction-type><words>D.S.</words></direction-type><sound dalsegno="1"/></direction>',
  ],
  [1, 2, 1, 2],
)
test([start, '', end(), words('Da Capo')], [1, 2, 3, 1, 2, 3, 4, 1, 2, 3, 4])
test([start, end('after-jump="yes"'), words('D.C.')], [1, 2, 1, 2, 3, 1, 2, 1, 2, 3])
test([start, start, end(), end()], [1, 2, 3, 2, 3, 4, 1, 2, 3, 2, 3, 4])
test([start, ending(1) + end(), ending(2), words('D.C.')], [1, 2, 1, 3, 4, 1, 3, 4])
test([start, ending('1,2') + end('times="3"'), ending(3)], [1, 2, 1, 2, 1, 3])
test([start, sound('tocoda="end" time-only="2"'), end(), sound('coda="end"')], [1, 2, 3, 1, 2, 4])
test([start, words('To Coda'), end(), sign('coda')], [1, 2, 3, 1, 2, 4])
test([words('D.S. al Fine'), ''], [1, 2], /Bar 1.*Missing Segno/)
test([sign('segno'), sign('segno'), words('D.S.')], [1, 2, 3], /Ambiguous Segno/)
test([sound('segno="a"'), sound('dalsegno="b"')], [1, 2], /Missing Segno/)
test(['', words('D.C. al Fine')], [1, 2], /Missing Fine/)
test(['', words('D.C. al Coda'), sign('coda')], [1, 2, 3], /To Coda/)
test([words('To Coda'), words('D.C. al Coda')], [1, 2], /Missing Coda/)
test(['', words('To Coda'), sign('coda')], [1, 2, 3], /no return/)
test([start, ending(1) + end(), ending(2) + end(), ending(3)], [1, 2, 1, 3, 1, 4])
test([start, ending('1,2') + end(), ending(3)], [1, 2, 1, 2, 1, 3])
test(
  [start, sign('segno'), ending(1) + end(), ending(2), words('D.S.')],
  [1, 2, 3, 1, 2, 4, 5, 2, 4, 5],
)
test([sign('segno'), sign('coda'), words('D.S. al Coda'), sign('coda')], [1, 2, 3, 1, 2, 4])
test([start, words('Fine'), end(), words('D.C. al Fine')], [1, 2, 3, 1, 2, 3, 4, 1, 2])
test([sound('segno="1"'), sound('tocoda="1"'), sound('dalsegno="1"')], [1, 2, 3], /Missing Coda/)
test([start, words('Fine'), end(), words('D.C. al Fine con rep.')], [1, 2, 3, 1, 2, 3, 4, 1, 2])
const dynamic = (level) =>
  '<direction><direction-type><dynamics><' + level + '/></dynamics></direction-type></direction>'
const route = test(
  [
    sound('tempo="72" damper-pedal="yes"') + dynamic('p'),
    sign('segno'),
    words('Fine'),
    sound('tempo="120" damper-pedal="no"') + dynamic('ff'),
    words('D.S. al Fine'),
  ],
  [1, 2, 3, 4, 5, 2, 3],
)
assert.deepEqual(
  route.notes.map((n) => n.dynamic),
  ['p', 'p', 'p', 'ff', 'ff', 'p', 'p'],
)
assert.deepEqual(
  route.tempos.map((m) => [m.at, m.bpm]),
  [
    [0, 72],
    [3, 120],
    [5, 72],
  ],
)
assert.deepEqual(
  route.pedal.map((p) => [p.at, p.down]),
  [
    [0, true],
    [3, false],
    [5, true],
  ],
)
const simile = (type, n = '', staff = '') =>
  '<attributes><measure-style ' +
  staff +
  '><measure-repeat type="' +
  type +
  '">' +
  n +
  '</measure-repeat></measure-style></attributes>'
assert.deepEqual(
  score([note('D'), note('E'), simile('start', 2), '', simile('stop') + note('F')]).notes.map(
    (e) => e.n,
  ),
  [62, 64, 62, 64, 65],
)
assert.deepEqual(
  score([note('D'), words('%'), simile('start', 1) + note('F')]).notes.map((e) => e.n),
  [62, 62, 65],
)
const both = note('D') + '<backup><duration>1</duration></backup>' + note('A', 2)
assert.deepEqual(
  score([both, simile('start', 1, 'number="2"') + note('E')]).notes.map((e) => e.n),
  [62, 69, 64, 69],
)
assert.match(score([simile('start', 1)]).warnings[0], /preceding/)
const skipped = test(
  [
    start + dynamic('p'),
    ending(1) + end() + dynamic('ff') + sound('tempo="120" damper-pedal="yes"'),
    ending(2),
  ],
  [1, 2, 1, 3],
)
assert.deepEqual(
  skipped.notes.map((e) => e.dynamic),
  ['p', 'ff', 'p', 'p'],
)
assert.equal(skipped.tempos.at(-1).bpm, 96)
assert.equal(skipped.pedal.at(-1).down, false)
console.log(
  'Verified navigation, repeat patterns, destination validation and restored performance state.',
)

const example = parse(readFileSync('examples/coda.musicxml', 'utf8'))
assert.deepEqual(example.warnings, [])
assert.deepEqual(
  example.measures.map((m) => Number(m.number)),
  [1, 2, 3, 4, 5, 6, 2, 3, 4, 7, 8],
)
assert.deepEqual(
  example.sections.map((s) => s.via),
  ['Start', 'D.S.', 'To Coda'],
)
assert.deepEqual(
  example.tempos.map((t) => t.bpm),
  [120, 108, 120],
)
