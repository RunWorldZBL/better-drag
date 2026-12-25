import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { build } from 'vite'

const result = await build({
  configFile: false,
  build: {
    write: false,
    lib: { entry: 'tests/gesture-browser/app.ts', name: 'GestureFixture', formats: ['iife'] },
  },
})
const bundle = (Array.isArray(result) ? result[0] : result).output.find(
  (chunk) => chunk.type === 'chunk',
)
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
try {
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 390, height: 844 } })
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.setDefaultTimeout(3000)
  await page.setContent(
    '<style>body{margin:0}main{margin:20px;width:300px;height:300px;touch-action:none}</style><main></main>',
  )
  await page.addScriptTag({ content: bundle.code })
  const read = () => page.evaluate(() => window.events)
  const reset = () =>
    page.evaluate(() => {
      window.events.length = 0
    })
  await page.mouse.move(40, 50)
  await page.mouse.down()
  await page.mouse.move(370, 350)
  await page.mouse.up()
  const drag = (await read()).filter((e) => e.name === 'transform')
  assert.deepEqual(drag.at(-1).origin, { x: 20, y: 30 })
  assert.deepEqual(drag.at(-1).translation, { x: 330, y: 300 })
  assert.equal(drag.at(-1).phase, 'end')
  await reset()
  const cdp = await page.context().newCDPSession(page)
  const touch = (type, ...points) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: points.map(([id, x, y]) => ({ id, x, y })),
    })
  await touch('touchStart', [1, 60, 60])
  await touch('touchMove', [1, 80, 60])
  await touch('touchStart', [1, 80, 60], [2, 130, 60])
  await touch('touchMove', [1, 80, 60], [2, 80, 160])
  await touch('touchEnd', [1, 80, 60])
  await touch('touchMove', [2, 100, 160])
  await touch('touchEnd')
  const pinch = await read()
  assert.ok(pinch.some((e) => e.name === 'rotate' && e.phase === 'end'))
  assert.ok(pinch.some((e) => e.name === 'pinch' && e.phase === 'end'))
  const final = pinch.filter((e) => e.name === 'transform').at(-1)
  assert.equal(final.phase, 'end')
  assert.ok(Math.abs(final.scale - 2) < 0.001 && Math.abs(final.rotation - 90) < 0.001)
  assert.ok(Math.abs(final.translation.x - 15) < 0.01)
  await reset()
  await page.mouse.move(60, 60)
  await page.mouse.down()
  await page.waitForFunction(() => document.body.dataset.phase === 'longPress/start')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  const hold = await read()
  assert.equal(hold.at(-1).reason, 'escape')
  assert.ok(hold.at(-1).time >= hold[0].time && hold.at(-1).duration >= 90)
  await reset()
  await page.mouse.wheel(0, 120)
  await page.waitForFunction(() => document.body.dataset.phase === 'wheel/end')
  assert.equal((await read()).at(-1).delta.y, 120)
  await reset()
  await touch('touchStart', [1, 80, 60])
  await touch('touchMove', [1, 80, 120])
  await touch('touchCancel')
  assert.equal((await read()).at(-1).reason, 'pointercancel')
  await reset()
  await page.mouse.down()
  await page.mouse.move(120, 60)
  await page.evaluate(() => window.handler.destroy())
  await page.mouse.up()
  await page.touchscreen.tap(60, 60)
  await page.mouse.wheel(0, 80)
  await page.waitForTimeout(160)
  assert.equal((await read()).at(-1).reason, 'destroyed')
  for (const reason of ['lostcapture', 'pointercancel']) {
    await reset()
    await page.evaluate(() => window.multi(false))
    await touch('touchStart', [1, 60, 60], [2, 100, 60])
    await touch('touchMove', [1, 80, 60], [2, 130, 60])
    const [a, b] = (await read())
      .filter((e) => e.name === 'multi' && e.phase === 'start')
      .map((e) => e.id)
    assert.ok(a !== b)
    await page.evaluate(
      ([id, reason]) => {
        const surface = document.querySelector('main')
        if (!surface.hasPointerCapture(id)) throw new Error('Missing capture')
        if (reason === 'lostcapture') surface.releasePointerCapture(id)
        // CDP touchCancel ends all fingers, so inject just the targeted interruption.
        else
          surface.dispatchEvent(
            new PointerEvent('pointercancel', {
              pointerId: id,
              pointerType: 'touch',
              bubbles: true,
            }),
          )
      },
      [a, reason],
    )
    await touch('touchMove', [1, 85, 60], [2, 180, 60])
    await touch('touchEnd')
    const events = await read()
    const first = events.filter((e) => e.name === 'multi' && e.id === a)
    const second = events.filter((e) => e.name === 'multi' && e.id === b)
    assert.equal(first.at(-1).reason, reason)
    assert.equal(second.at(-1).phase, 'end')
    assert.equal(second.at(-1).translation.x, 80)
    assert.equal(events.filter((e) => e.name === 'transform').at(-1).reason, reason)
    await page.evaluate(() => window.handler.destroy())
  }
  await reset()
  await page.evaluate(() => window.multi(true))
  await touch('touchStart', [1, 60, 60])
  await touch('touchMove', [1, 120, 60])
  const nestedId = (await read()).find((e) => e.key === 'child').id
  assert.equal(
    await page.evaluate((id) => document.querySelector('main div').hasPointerCapture(id), nestedId),
    true,
  )
  await touch('touchEnd')
  for (const key of ['multi', 'child'])
    assert.equal((await read()).filter((e) => e.key === key).at(-1).phase, 'end')
  await page.evaluate(() => window.handler.destroy())
  for (const reverse of [false, true]) {
    await reset()
    await page.evaluate((reverse) => window.double(reverse), reverse)
    await page.mouse.click(50, 40)
    await page.waitForTimeout(100)
    await page.mouse.click(62, 40)
    assert.deepEqual(
      (await read()).map((e) => e.key),
      ['wide'],
    )
    await page.evaluate(() => window.handler.destroy())
  }
  await reset()
  await page.evaluate(() => window.expire())
  assert.deepEqual(
    (await read()).map((e) => e.key),
    ['tap'],
  )
  assert.deepEqual(errors, [])
  console.log('Gesture browser checks passed', browser.version())
} finally {
  await browser.close()
}
