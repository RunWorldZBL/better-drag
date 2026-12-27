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
  // Presses bubble child-first. Moves must still reach the earlier parent binding first.
  assert.deepEqual(
    (await read()).filter((e) => e.name === 'multi' && e.source === 'move').map((e) => e.key),
    ['multi', 'child'],
  )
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
  // A completed first tap may still be waiting for a second one. Interruptions
  // must discard that candidate, and a later tap should still expire normally.
  for (const reason of ['escape', 'blur', 'pagehide', 'hidden']) {
    const trace = await page.evaluate(async (reason) => {
      const { gestures, send } = window
      const pad = document.querySelector('main')
      const trace = []
      const binding = gestures(pad, {
        mode: 'exclusive',
        recognizers: ['wheel', { name: 'doubleTap', interval: 60 }, 'tap'],
        onGesture(e) {
          if (e.name === 'wheel') tap(10)
          else trace.push([e.name, e.center.x])
        },
      })
      function tap(x) {
        send(pad, 'down', x)
        send(pad, 'up', x)
      }
      // This tap is queued until the outer wheel callback returns.
      if (reason === 'blur') pad.dispatchEvent(new WheelEvent('wheel', { deltaY: 20 }))
      else tap(10)
      if (reason === 'escape') window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      else if (reason === 'hidden') {
        Object.defineProperty(document, 'hidden', { configurable: true, value: true })
        try {
          document.dispatchEvent(new Event('visibilitychange'))
        } finally {
          delete document.hidden
        }
      } else window.dispatchEvent(new Event(reason))
      tap(12)
      await new Promise((resolve) => setTimeout(resolve, 100))
      binding.destroy()
      return trace
    }, reason)
    assert.deepEqual(trace, [['tap', 12]], reason)
  }
  // An interruption can synchronously start several previously idle bindings.
  // Existing later bindings see that interruption. Newly registered ones do not.
  const reentered = await page.evaluate(() => {
    const { gestures, send } = window
    const pad = document.querySelector('main')
    const other = document.createElement('div')
    document.body.append(other)
    const trace = []
    const handles = Array.from({ length: 100 }, () => gestures(document.createElement('div')))
    const failure = new Error('interruption failed')
    window.addEventListener(
      'error',
      (e) => {
        if (e.error === failure) {
          e.preventDefault()
          trace.push(['b', 'error'])
        }
      },
      { once: true },
    )
    function bind(name) {
      handles.push(
        gestures(other, {
          recognizers: ['multi'],
          onGesture(e) {
            trace.push([name, e.reason ?? e.phase])
            if (name === 'b' && e.reason === 'blur') throw failure
          },
        }),
      )
    }
    handles.push(
      gestures(pad, {
        recognizers: ['multi'],
        onGesture(e) {
          if (e.reason === 'blur') {
            companion.cancel()
            bind('new')
            send(other, 'down', 10)
          }
        },
      }),
    )
    const companion = gestures(pad)
    handles.push(companion)
    for (const name of ['a', 'b', 'c']) bind(name)
    send(pad, 'down', 0)
    window.dispatchEvent(new Event('blur'))
    send(other, 'up', 10)
    for (const handle of handles) handle.destroy()
    other.remove()
    return trace
  })
  assert.deepEqual(reentered, [
    ['a', 'start'],
    ['b', 'start'],
    ['c', 'start'],
    ['new', 'start'],
    ['a', 'blur'],
    ['b', 'blur'],
    ['b', 'error'],
    ['c', 'blur'],
    ['new', 'end'],
  ])
  const interruptedWheel = await page.evaluate(() => {
    const pad = document.querySelector('main')
    const trace = []
    const binding = window.gestures(pad, {
      recognizers: ['wheel', 'wheel'],
      onGesture(e) {
        trace.push(e.name)
        window.dispatchEvent(new Event('blur'))
      },
    })
    pad.dispatchEvent(new WheelEvent('wheel', { deltaY: 20 }))
    binding.destroy()
    return trace
  })
  assert.deepEqual(interruptedWheel, ['wheel'])
  const measured = await page.evaluate(() => {
    const { gestures, send } = window
    const pad = document.createElement('div')
    document.body.append(pad)
    const trace = []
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
  // DOM callbacks. A parent can unbind the child before it receives a move or release.
  for (const [idle, phase] of [
    [0, 'start'],
    [100, 'start'],
    [100, 'end'],
  ]) {
    await page.evaluate(
      ([idle, phase]) => {
        const { gestures } = window
        const pad = document.querySelector('main')
        const child = document.createElement('section')
        child.style.height = '100%'
        pad.append(child)
        const others = Array.from({ length: idle }, () => gestures(document.createElement('div')))
        const trace = []
        const record = (name) => (e) => trace.push(`${name} ${e.phase}`)
        const parent = gestures(pad, {
          onGesture(e) {
            trace.push(`parent ${e.phase}`)
            if (e.phase === phase && !replacement)
              queueMicrotask(() => {
                second.destroy()
                replacement = gestures(child, { onGesture: record('replacement') })
              })
          },
        })
        let replacement
        const second = gestures(child, { onGesture: record('child') })
        const third = gestures(document.body, { onGesture: record('third') })
        window.finishNested = () => {
          for (const binding of [second, parent, third, replacement, ...others]) binding.destroy()
          child.remove()
          return trace
        }
      },
      [idle, phase],
    )
    for (let i = 0; i < 2; i++) {
      await page.mouse.move(50, 50)
      await page.mouse.down()
      await page.mouse.move(90, 50)
      await page.mouse.up()
    }
    assert.deepEqual(await page.evaluate(() => window.finishNested()), [
      'parent start',
      ...(phase === 'end' ? ['child start'] : []),
      'third start',
      'parent end',
      ...(phase === 'end' ? ['child cancel'] : []),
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
    const trace = []
    let block = true
    const observe = (event) => {
      trace.push('observer')
      if (block) event.stopImmediatePropagation()
    }
    const record = (name) => (e) => {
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
    function drag() {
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
    const trace = []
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
    const trace = []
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
    const trace = []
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
    const trace = []
    const frame = document.createElement('iframe')
    document.body.append(frame)
    const bind = (pad, label) =>
      gestures(pad, {
        onGesture: (e) => trace.push([label, e.phase, e.translation.x]),
      })
    const parent = bind(document.body, 'parent')
    const old = bind(frame.contentDocument.body, 'old')
    send(document.body, 'down', 0)
    send(frame.contentDocument.body, 'down', 0)
    send(frame.contentDocument.body, 'move', 10)
    await new Promise((resolve) => {
      frame.onload = resolve
      frame.srcdoc = '<body></body>'
    })
    const pad = frame.contentDocument.body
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
  console.log('Gesture browser checks passed', browser.version())
} finally {
  await browser.close()
}
