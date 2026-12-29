import assert from 'node:assert/strict'
import { PDFDocument, PDFName, decodePDFRawStream } from 'pdf-lib'
import { graphicCover, stripFingerings } from './score-pdf.js'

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
