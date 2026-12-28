import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { resolve } from 'node:path'
import type { Browser } from 'playwright-core'
import { build } from 'vite'
import type { GestureBinding, GestureEvent } from '../packages/gestures/src/index.ts'
import type { GestureWindow } from '../tests/gesture-browser/app.ts'
import {
  verifyCaptureLoss,
  verifyForwardedCapture,
  verifyIdReuse,
  verifyImmediateRelease,
  verifyInterruptOrder,
  verifyInterrupts,
  verifyNativeRelease,
  verifyNestedInterrupts,
  verifyOverlap,
  verifyReentry,
  verifyRetainedEvents,
  verifyStoppedRelease,
  verifyUnrelatedContact,
  verifyVisibility,
  verifyWindowSnapshot,
} from '../tests/gesture-browser/reentry.ts'

declare const window: GestureWindow & {
  heldAfterDestroy: boolean
  finishNested(): string[]
}

function last(events: GestureEvent[]) {
  const event = events.at(-1)
  assert.ok(event, 'Expected a gesture event')
  return event
}

// These native event-order checks also run in Firefox and WebKit. Chrome
// alone adds CDP touch injection and counts retained DOM nodes.
const eventChecks = [
  verifyReentry,
  verifyInterrupts,
  verifyCaptureLoss,
  verifyIdReuse,
  verifyImmediateRelease,
  verifyUnrelatedContact,
  verifyInterruptOrder,
  verifyOverlap,
  verifyWindowSnapshot,
  verifyVisibility,
  verifyNestedInterrupts,
  verifyNativeRelease,
  verifyForwardedCapture,
  verifyStoppedRelease,
]
const cache = resolve('tests/performance/node_modules/.cache')
const browsers = resolve(cache, 'browsers')
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(browsers))
  process.env.PLAYWRIGHT_BROWSERS_PATH = browsers
const { chromium, firefox, webkit } = await import('playwright-core')
const result = await build({
  configFile: false,
  build: {
    write: false,
    lib: { entry: 'tests/gesture-browser/app.ts', name: 'GestureFixture', formats: ['iife'] },
  },
})
const buildResult = Array.isArray(result) ? result[0] : result
assert.ok(buildResult && 'output' in buildResult)
const bundle = buildResult.output.find((chunk) => chunk.type === 'chunk')
assert.ok(bundle, 'Missing gesture fixture bundle')
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
try {
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 390, height: 844 } })
  const errors: string[] = []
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
  const drag = last((await read()).filter((e) => e.name === 'transform'))
  assert.deepEqual(drag.origin, { x: 20, y: 30 })
  assert.deepEqual(drag.translation, { x: 330, y: 300 })
  assert.equal(drag.phase, 'end')
  await reset()
  const cdp = await page.context().newCDPSession(page)
  const touch = (
    type: 'touchStart' | 'touchMove' | 'touchEnd' | 'touchCancel',
    ...points: [id: number, x: number, y: number][]
  ) =>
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
  const final = last(pinch.filter((e) => e.name === 'transform'))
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
  assert.ok(hold[0])
  const release = last(hold)
  assert.equal(release.reason, 'escape')
  assert.ok(release.time >= hold[0].time && release.duration >= 90)
  await reset()
  await page.mouse.wheel(0, 120)
  await page.waitForFunction(() => document.body.dataset.phase === 'wheel/end')
  assert.equal(last(await read()).delta.y, 120)
  await reset()
  await touch('touchStart', [1, 80, 60])
  await touch('touchMove', [1, 80, 120])
  await touch('touchCancel')
  assert.equal(last(await read()).reason, 'pointercancel')
  await reset()
  await page.mouse.down()
  await page.mouse.move(120, 60)
  await page.evaluate(() => window.handler.destroy())
  await page.mouse.up()
  await page.touchscreen.tap(60, 60)
  await page.mouse.wheel(0, 80)
  await page.waitForTimeout(160)
  assert.equal(last(await read()).reason, 'destroyed')
  for (const reason of ['lostcapture', 'pointercancel']) {
    await reset()
    await page.evaluate(() => window.multi(false))
    await touch('touchStart', [1, 60, 60], [2, 100, 60])
    await touch('touchMove', [1, 80, 60], [2, 130, 60])
    const [a, b] = (await read())
      .filter((e) => e.name === 'multi' && e.phase === 'start')
      .map((e) => e.id)
    assert.ok(a !== undefined && b !== undefined && a !== b)
    await page.evaluate(
      ({ id, reason }) => {
        const surface = document.querySelector('main')
        if (!surface?.hasPointerCapture(id)) throw new Error('Missing capture')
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
      { id: a, reason },
    )
    await touch('touchMove', [1, 85, 60], [2, 180, 60])
    await touch('touchEnd')
    const events = await read()
    const first = events.filter((e) => e.name === 'multi' && e.id === a)
    const second = events.filter((e) => e.name === 'multi' && e.id === b)
    assert.equal(last(first).reason, reason)
    assert.equal(last(second).phase, 'end')
    assert.equal(last(second).translation.x, 80)
    assert.equal(last(events.filter((e) => e.name === 'transform')).reason, reason)
    await page.evaluate(() => window.handler.destroy())
  }
  await reset()
  await page.evaluate(() => window.multi(true))
  await touch('touchStart', [1, 60, 60])
  await touch('touchMove', [1, 120, 60])
  // Presses bubble child-first. Moves must still reach the earlier parent binding first.
  assert.deepEqual(
    (await read()).filter((e) => e.name === 'multi' && e.source === 'move').map((e) => e.key),
    ['multi', 'child'],
  )
  const nestedId = (await read()).find((e) => e.key === 'child')?.id
  assert.ok(nestedId !== undefined)
  assert.equal(
    await page.evaluate(
      (id) => document.querySelector('main div')?.hasPointerCapture(id),
      nestedId,
    ),
    true,
  )
  await touch('touchEnd')
  for (const key of ['multi', 'child'])
    assert.equal(last((await read()).filter((e) => e.key === key)).phase, 'end')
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
  const measured = await page.evaluate(() => {
    const { gestures, send } = window
    const pad = document.createElement('div')
    document.body.append(pad)
    const trace: [string, number][] = []
    const binding = gestures(pad, {
      onGesture: (e) => trace.push([e.phase, e.translation.x]),
    })
    const measure = pad.getBoundingClientRect.bind(pad)
    for (let i = 0; i < 2; i++) {
      pad.getBoundingClientRect = () => {
        pad.getBoundingClientRect = measure
        send(pad, 'down', 10)
        return measure()
      }
      send(pad, 'down', 0)
      send(document.body, 'move', 20)
      send(document.body, 'up', 30)
    }
    pad.remove()
    binding.destroy()
    return trace
  })
  assert.deepEqual(measured, [
    ['start', 10],
    ['end', 20],
    ['start', 10],
    ['end', 20],
  ])
  await page.evaluate(() => {
    const pad = document.querySelector('main')
    if (!pad) throw new Error('Missing pad')
    const measure = pad.getBoundingClientRect.bind(pad)
    const binding = window.gestures(pad)
    pad.getBoundingClientRect = () => {
      pad.getBoundingClientRect = measure
      binding.destroy()
      return measure()
    }
    pad.addEventListener(
      'pointerdown',
      (e) => {
        window.heldAfterDestroy = pad.hasPointerCapture(e.pointerId)
      },
      { once: true },
    )
  })
  await page.mouse.click(50, 50)
  assert.equal(await page.evaluate(() => window.heldAfterDestroy), false)
  // A native input, unlike a synthetic dispatch from JS, runs microtasks between
  // DOM callbacks. The parent may therefore unbind the child before its first move.
  for (const idle of [0, 100]) {
    await page.evaluate((idle) => {
      const { gestures } = window
      const pad = document.querySelector('main')
      if (!pad) throw new Error('Missing pad')
      const child = document.createElement('section')
      child.style.height = '100%'
      pad.append(child)
      const others = Array.from({ length: idle }, () => gestures(document.createElement('div')))
      const trace: string[] = []
      const record = (name: string) => (e: GestureEvent) => trace.push(`${name} ${e.phase}`)
      const parent = gestures(pad, {
        onGesture(e) {
          trace.push(`parent ${e.phase}`)
          if (e.phase === 'start' && !replacement)
            queueMicrotask(() => {
              second.destroy()
              replacement = gestures(child, { onGesture: record('replacement') })
            })
        },
      })
      let replacement: GestureBinding
      const second = gestures(child, { onGesture: record('child') })
      const third = gestures(document.body, { onGesture: record('third') })
      window.finishNested = () => {
        for (const binding of [second, parent, third, replacement, ...others]) binding.destroy()
        child.remove()
        return trace
      }
    }, idle)
    for (let i = 0; i < 2; i++) {
      await page.mouse.move(50, 50)
      await page.mouse.down()
      await page.mouse.move(90, 50)
      await page.mouse.up()
    }
    assert.deepEqual(await page.evaluate(() => window.finishNested()), [
      'parent start',
      'third start',
      'parent end',
      'third end',
      'parent start',
      'third start',
      'replacement start',
      'parent end',
      'third end',
      'replacement end',
    ])
  }
  const ordering = await page.evaluate(() => {
    const { gestures, send } = window
    const pad = document.querySelector('main')
    if (!pad) throw new Error('Missing pad')
    const trace: string[] = []
    let block = true
    const observe = (event: PointerEvent) => {
      trace.push('observer')
      if (block) event.stopImmediatePropagation()
    }
    const record = (name: string) => (e: GestureEvent) => {
      if (e.source === 'move') trace.push(name)
    }
    let nested = false
    const first = gestures(pad, {
      accept() {
        if (!nested) {
          nested = true
          send(pad, 'down', 0)
        }
        return true
      },
      onGesture: record('first'),
    })
    window.addEventListener('pointermove', observe, true)
    const second = gestures(pad, { onGesture: record('second') })
    const drag = () => {
      send(pad, 'down', 0)
      send(document.body, 'move', 10)
      send(document.body, 'up', 10)
    }
    drag()
    block = false
    drag()
    first.destroy()
    first.destroy()
    drag()
    second.destroy()
    const third = gestures(pad, { onGesture: record('third') })
    drag()
    third.destroy()
    window.removeEventListener('pointermove', observe, true)
    return trace
  })
  assert.deepEqual(ordering, [
    'first',
    'observer',
    'first',
    'observer',
    'second',
    'observer',
    'second',
    'observer',
    'third',
  ])
  const recovered = await page.evaluate(() => {
    const { gestures, send } = window
    const pad = document.querySelector('main')
    if (!pad) throw new Error('Missing pad')
    const trace: string[] = []
    const failure = new Error('gesture failure')
    window.addEventListener(
      'error',
      (event) => {
        if (event.error === failure) {
          event.preventDefault()
          trace.push('error')
        }
      },
      { once: true },
    )
    const first = gestures(pad, {
      onGesture(e) {
        trace.push(`first ${e.phase}`)
        if (e.center.x === 20) throw failure
      },
    })
    const second = gestures(pad, {
      onGesture: (e) => trace.push(`second ${e.source}`),
    })
    for (const x of [20, 30]) {
      send(pad, 'down', 0)
      send(document.body, 'move', x)
      send(document.body, 'up', x)
    }
    first.destroy()
    second.destroy()
    return trace
  })
  assert.deepEqual(recovered, [
    'first start',
    'error',
    'second move',
    'second up',
    'first start',
    'second move',
    'first end',
    'second up',
  ])
  const restarted = await page.evaluate(() => {
    const { gestures, send } = window
    const pad = document.querySelector('main')
    if (!pad) throw new Error('Missing pad')
    const trace: [string, number][] = []
    const first = gestures(pad, {
      onGesture(e) {
        if (e.phase !== 'start') return
        second.cancel()
        send(pad, 'down', 100)
        send(document.body, 'move', 120)
        first.destroy()
      },
    })
    const second = gestures(pad, {
      onGesture: (e) => trace.push([e.phase, e.translation.x]),
    })
    send(pad, 'down', 0)
    send(document.body, 'move', 25)
    send(document.body, 'move', 140)
    send(document.body, 'up', 145)
    first.destroy()
    second.destroy()
    return trace
  })
  // A replacement using the same pointer ID must not inherit the interrupted move.
  assert.deepEqual(restarted, [
    ['start', 20],
    ['update', 40],
    ['end', 45],
  ])
  const replacement = await page.evaluate(() => {
    const { gestures, send } = window
    const pad = document.querySelector('main')
    if (!pad) throw new Error('Missing pad')
    const trace: [string, number][] = []
    const binding = gestures(pad, {
      onGesture(e) {
        trace.push([e.phase, e.translation.x])
        if (e.phase === 'end' && e.center.x === 10) {
          binding.cancel()
          send(pad, 'down', 100)
        }
      },
    })
    send(pad, 'down', 0)
    send(document.body, 'up', 10)
    send(document.body, 'move', 120)
    send(document.body, 'up', 125)
    binding.destroy()
    return trace
  })
  assert.deepEqual(replacement, [
    ['start', 10],
    ['end', 10],
    ['start', 20],
    ['end', 25],
  ])
  const frames = await page.evaluate(async () => {
    const { gestures, send } = window
    const trace: [string, string, number][] = []
    const frame = document.createElement('iframe')
    document.body.append(frame)
    const bind = (pad: HTMLElement, label: string) =>
      gestures(pad, {
        onGesture: (e) => trace.push([label, e.phase, e.translation.x]),
      })
    const parent = bind(document.body, 'parent')
    const previous = frame.contentDocument?.body
    if (!previous) throw new Error('Missing initial frame body')
    const old = bind(previous, 'old')
    send(document.body, 'down', 0)
    send(previous, 'down', 0)
    send(previous, 'move', 10)
    await new Promise((resolve) => {
      frame.onload = resolve
      frame.srcdoc = '<body></body>'
    })
    const pad = frame.contentDocument?.body
    if (!pad) throw new Error('Missing replacement frame body')
    const current = bind(pad, 'current')
    old.destroy()
    send(pad, 'down', 0)
    send(document.body, 'move', 20)
    send(pad, 'move', 30)
    parent.destroy()
    current.destroy()
    frame.remove()
    return trace
  })
  assert.deepEqual(frames, [
    ['old', 'start', 10],
    ['old', 'cancel', 10],
    ['parent', 'start', 20],
    ['current', 'start', 30],
    ['parent', 'cancel', 20],
    ['current', 'cancel', 30],
  ])
  assert.deepEqual(errors, [])
  for (const check of eventChecks) await check(page)
  await verifyRetainedEvents(page, cdp)
  assert.deepEqual(errors, [])
  console.log(
    'Gesture browser checks passed',
    chromium.name(),
    browser.version(),
    eventChecks.length,
  )
} finally {
  await browser.close()
}

for (const engine of [firefox, webkit]) {
  if (!existsSync(engine.executablePath()) && process.env.REQUIRE_ALL_BROWSERS !== '1') {
    console.log('Gesture browser checks skipped (not installed)', engine.name())
    continue
  }
  await mkdir(cache, { recursive: true })
  const home = await mkdtemp(resolve(cache, 'gesture-profile-'))
  let browser: Browser | undefined
  try {
    for (const directory of [
      'Downloads',
      'Documents',
      'Library/Application Support/Firefox/Profiles',
      'Library/Caches/Firefox/Profiles',
    ])
      await mkdir(resolve(home, directory), { recursive: true })
    browser = await engine.launch({ env: { ...process.env, HOME: home, CFFIXED_USER_HOME: home } })
    for (const check of eventChecks) {
      const page = await browser.newPage({ offline: true, viewport: { width: 390, height: 844 } })
      const errors: string[] = []
      page.on('pageerror', (e) => errors.push(e.message))
      await page.setContent('<main></main>')
      await page.addScriptTag({ content: bundle.code })
      await page.evaluate(() => window.handler.destroy())
      await check(page)
      await page.close()
      assert.deepEqual(errors, [], `${engine.name()} ${check.name}`)
    }
    console.log(
      'Gesture browser checks passed',
      engine.name(),
      browser.version(),
      eventChecks.length,
    )
  } finally {
    try {
      await browser?.close()
    } finally {
      await rm(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    }
  }
}
