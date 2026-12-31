import { chromium } from 'playwright-core'
import { mkdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import assert from 'node:assert/strict'
const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-unsafe-swiftshader', '--mute-audio'],
})
mkdirSync('.test', { recursive: true })
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const errors = []
  page.on('console', (m) => console.log(m.text()))
  page.on('pageerror', (m) => {
    errors.push(m)
    console.log(m)
  })
  await page.goto(pathToFileURL(resolve('index.html')).href)
  const snap = async (name) => {
    await page.waitForTimeout(370)
    await page.screenshot({ path: '.test/' + name + '.png' })
  }
  await snap('start')
  assert.equal(await page.locator('#fingers').getAttribute('aria-pressed'), 'true')
  assert.ok(await page.locator('#hands').isVisible())
  assert.equal(await page.locator('#duration').textContent(), '1:46')
  await page.click('#play')
  await page.waitForTimeout(1600)
  await snap('playing')
  await page.click('#play')
  assert.ok(Number(await page.locator('#seek').inputValue()) > 1)
  await page.locator('#seek').fill('31.5')
  await snap('mid')
  await page.click('#next')
  await page.click('#title')
  await snap('pieces')
  await page.click('#pieces button:first-child')
  await page.click('#fingers')
  await snap('bare')
  assert.ok(await page.locator('#hands').isHidden())
  await page.click('#fingers')
  await page.click('#speed')
  await page.getByRole('button', { name: '1.5×', exact: true }).click()
  assert.equal(await page.locator('#speed').textContent(), '1.5×')
  await page.keyboard.press('m')
  assert.equal(await page.locator('#volume').inputValue(), '0')
  await page.keyboard.press('m')
  assert.equal(await page.locator('#volume').inputValue(), '75')
  await page.mouse.move(638, 690)
  await page.mouse.down()
  await page.mouse.move(875, 700, { steps: 12 })
  await page.mouse.up()
  await page.click('#title')
  await page.getByText('Morning Light', { exact: true }).click()
  assert.equal(await page.locator('#name').textContent(), 'Morning Light')
  await page.click('#loop')
  await page.locator('#seek').fill('55.00')
  await page.click('#play')
  await page.waitForTimeout(680)
  assert.ok(Number(await page.locator('#seek').inputValue()) < 3)
  await page.click('#play')
  await page.click('#next')
  assert.equal(await page.locator('#name').textContent(), 'Für Elise')
  await page.click('#play')
  await page.waitForTimeout(800)
  await page.click('#play')
  assert.ok(Number(await page.locator('#seek').inputValue()) > 0.5)
  await page.locator('#seek').fill('86.12')
  await snap('beethoven')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.locator('#seek').fill('110')
  await snap('treble')
  await page.click('#title')
  await page.getByText('J. S. Bach').click()
  assert.equal(await page.locator('#name').textContent(), 'Prelude in C major')
  await page.click('#play')
  await page.waitForTimeout(1000)
  await page.click('#play')
  assert.ok(Number(await page.locator('#seek').inputValue()) > 0.5)
  await page.locator('#seek').fill('123')
  await snap('phone')
  await page.click('#previous')
  assert.equal(await page.locator('#name').textContent(), 'Für Elise')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
import { pieces, black, keyX } from './src/score.js'
import { pose } from './src/hands.js'
import mesh from './src/hand.json' with { type: 'json' }
assert.ok(mesh.tri.every((index) => index >= 0 && index < mesh.points.length / 3))
assert.equal(mesh.colors.length, mesh.points.length)
for (let i = 0; i < mesh.weight.length; i += 4) {
  const total = mesh.weight.slice(i, i + 4).reduce((a, b) => a + b, 0)
  assert.ok(Math.abs(total - 1) < 0.002, 'Skinning weights must sum to one')
}
for (const piece of pieces) {
  let lastTime = 0
  for (const event of piece.events) {
    assert.ok(event.at >= lastTime && event.dur > 0 && event.pedal >= event.at + event.dur)
    assert.ok(event.v > 0 && event.v <= 1)
    lastTime = event.at
    const hand = pose(piece, event.hand, event.at, 0, 6.32)
    const finger = hand.shadow[1 + event.finger]
    assert.ok(Math.abs(finger[0] - event.x) < 0.05, 'Fingertip should meet its key')
    assert.ok(event.at >= 0 && event.pedal <= piece.duration && event.n >= 21 && event.n <= 108)
    // A fingertip must land on the playable portion of the correct
    // layer. Raised keys end 34.8 percent of a key length from the front.
    const blackFront = 6.32 * 0.348
    assert.ok(finger[1] > 0 && finger[1] < 6.32)
    if (black(event.n)) assert.ok(finger[1] > blackFront)
    else if (finger[1] >= blackFront) {
      // A chord on both key levels can put a pad between the raised keys.
      assert.ok(
        piece.events.some(
          (e) =>
            (e.at === event.at || (e.holdBass && e.at > event.at && e.at < event.at + event.dur)) &&
            e.hand === event.hand &&
            black(e.n),
        ),
      )
      for (const n of [event.n - 1, event.n + 1]) {
        if (black(n)) assert.ok(Math.abs(keyX(n) - finger[0]) > 0.31)
      }
    }
    assert.ok(finger[5] > 0.98, 'Finger should be down at the onset')
  }
  // Check transitions in addition to exact contact frames. These bounds
  // include the thumb's metacarpal, unlike the four other fingers.
  for (let frame = 0; frame < piece.duration * 60; frame++) {
    const hands = [0, 1].map((side) => pose(piece, side, frame / 60, 0, 6.32))
    assert.ok(hands[1].offset - hands[0].offset > 4, 'Wrists must stay apart')
    for (const a of hands[0].shadow.slice(1))
      for (const b of hands[1].shadow.slice(1))
        assert.ok(
          Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) > 0.56,
          'Opposing fingertips overlap',
        )
    for (const { joints } of hands) {
      const pinky = Math.atan2(joints[68] - joints[64], joints[69] - joints[65])
      assert.ok(
        pinky >= -0.29 && pinky <= 0.66,
        'Pinky splayed in ' + piece.title + ' at ' + frame / 60,
      )
      for (let f = 0; f < 5; f++) {
        const start = f * 16
        const reach = Math.hypot(
          ...[0, 1, 2].map((axis) => joints[start + axis + 12] - joints[start + axis]),
        )
        const normal = [4, 3.23, 3.52, 3.29, 2.67][f]
        const boneLength = [0, 4, 8].reduce(
          (total, base) =>
            total +
            Math.hypot(
              ...[0, 1, 2].map(
                (axis) => joints[start + base + axis + 4] - joints[start + base + axis],
              ),
            ),
          0,
        )
        if (f > 0)
          assert.ok(
            Math.abs(boneLength / normal - 1) < 0.04,
            'Finger changed length in ' + piece.title,
          )
        assert.ok(
          reach > normal * 0.6 && reach < [4.4, 3.45, 3.6, 3.48, 2.8][f],
          'Excessive reach in ' + piece.title,
        )
      }
    }
  }
  console.log('Checked', piece.events.length, 'notes in', piece.title)
}
