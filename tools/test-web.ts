import assert from 'node:assert/strict'
import { after, before, beforeEach, test } from 'node:test'
import { type Browser, type CDPSession, chromium, type Page } from 'playwright-core'
import { createServer, type ViteDevServer } from 'vite'

import type { DragEvent, DragInput, Point } from '../packages/core/src/index.ts'
import type {
  DragController,
  DragGroup,
  DragPlugin,
  WebDragOptions,
} from '../packages/web/src/index.ts'

// Browser globals from tests/web/index.html, scoped to this test module.
declare const lib: typeof import('../packages/web/src/index.ts')
declare const box: HTMLButtonElement
declare const outer: HTMLDivElement
declare const trace: DragEvent[]
declare let clicks: number
declare const window: Window & {
  api: DragController
  parentDrag: DragController
  second: DragController
  group: DragGroup
  pluginLog: [string, string][]
  data: [number, Point]
}
let server: ViteDevServer
let browser: Browser
let page: Page
let cdp: CDPSession
const state = () =>
  page.evaluate(() => ({
    position: window.api.position,
    phase: window.api.phase,
    style: box.style.translate,
    transform: box.style.transform,
    clicks,
    events: trace.map((e) => e.type),
  }))
async function start(x = 40, y = 40) {
  await page.mouse.move(x, y)
  await page.mouse.down()
}
async function touch(type: 'Start' | 'Move' | 'End' | 'Cancel', points: [number, number][]) {
  await cdp.send('Input.dispatchTouchEvent', {
    type: `touch${type}`,
    touchPoints: points.map(([x, y], i) => ({ x, y, id: i + 1 })),
  })
}
before(async () => {
  server = await createServer({
    configFile: false,
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    logLevel: 'error',
    optimizeDeps: { noDiscovery: true },
  })
  await server.listen()
  browser = await chromium.launch({ channel: 'chrome', headless: true })
})
beforeEach(async () => {
  if (page) await page.close()
  page = await browser.newPage({ hasTouch: true, viewport: { width: 500, height: 600 } })
  cdp = await page.context().newCDPSession(page)
  const url = server.resolvedUrls?.local[0]
  assert.ok(url, 'Vite must serve the Web fixture locally')
  await page.goto(new URL('tests/web/', url).href)
  assert.ok(await page.evaluate(() => typeof lib.drag === 'function'), 'web entry should load')
})
after(async () => {
  await browser?.close()
  await server?.close()
})
test('tap survives, a free diagonal drag follows both axes and does not click even on return', async () => {
  await page.evaluate(() => {
    window.api = lib.drag(box)
    window.api.on('*', (e) => trace.push(e))
  })
  await page.mouse.click(40, 40)
  await start()
  await page.mouse.move(140, 125)
  assert.equal(await page.evaluate(() => box.getBoundingClientRect().left), 120)
  assert.deepEqual((await state()).position, { x: 100, y: 85 })
  await page.mouse.move(40, 40)
  await page.mouse.up()
  const result = await state()
  assert.equal(result.clicks, 1)
  assert.deepEqual(result.events, [
    'down',
    'tap',
    'down',
    'dragStart',
    'dragMove',
    'change',
    'dragMove',
    'change',
    'release',
    'settled',
  ])
  assert.equal(result.phase, 'idle')
  assert.equal(result.transform, '')
})
test('Esc, pointer cancellation, detachment and blur restore the origin without committing', async () => {
  await page.evaluate(() => {
    window.api = lib.drag(box, { position: { x: 5, y: 10 }, onCancel: (e) => trace.push(e) })
  })
  await start()
  await page.mouse.move(110, 170)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  assert.deepEqual((await state()).position, { x: 5, y: 10 })
  await start()
  await page.mouse.move(110, 170)
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.mouse.up()
  await touch('Start', [[45, 50]])
  await touch('Move', [[80, 140]])
  await touch('Cancel', [])
  await start()
  await page.mouse.move(110, 170)
  await page.evaluate(() => box.remove())
  await page.mouse.up()
  assert.deepEqual(await page.evaluate(() => trace.map((e) => [e.reason, e.commit])), [
    ['escape', false],
    ['blur', false],
    ['pointercancel', false],
    ['detached', false],
  ])
})
test('arrows stay focused, respect bounds, and Shift accelerates', async () => {
  await page.evaluate(() => {
    window.api = lib.drag(box, {
      keyboard: { step: 5, accelerated: 20 },
      bounds: { left: 0, top: 0, right: 16, bottom: 16 },
    })
  })
  await page.focus('#box')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Shift+ArrowRight')
  assert.deepEqual((await state()).position, { x: 16, y: 5 })
  assert.equal((await state()).phase, 'idle')
})

test('nested drags transfer only unconsumed travel, or wait for the next press in discrete mode', async () => {
  for (const mode of ['continuous', 'discrete', false] as const) {
    await page.evaluate((mode) => {
      window.parentDrag = lib.drag(outer, { onDragMove: (e) => trace.push(e) })
      window.api = lib.drag(box, {
        bounds: { left: 0, top: 0, right: 15, bottom: 50 },
        handoff: mode && { target: window.parentDrag, mode, axis: 'y' },
      })
    }, mode)
    await start()
    await page.mouse.move(100, 130)
    await page.mouse.up()
    assert.deepEqual((await state()).position, { x: 15, y: 50 })
    assert.deepEqual(await page.evaluate(() => window.parentDrag.position), {
      x: 0,
      y: mode === 'continuous' ? 40 : 0,
    })
    if (mode === 'discrete') {
      await start(60, 90)
      await page.mouse.move(60, 120)
      await page.mouse.up()
      assert.deepEqual(await page.evaluate(() => window.parentDrag.position), { x: 0, y: 30 })
    }
    assert.equal(await page.evaluate(() => window.parentDrag.phase), 'idle')
    await page.evaluate(() => {
      window.api.destroy()
      window.parentDrag.destroy()
    })
  }
})
test('auto, controlled and pure events can switch while preserving host CSS and teardown', async () => {
  await page.evaluate(() => {
    box.style.translate = '11px 4px'
    window.api = lib.drag(box, { mode: 'events', onChange: (e) => trace.push(e) })
  })
  await start()
  await page.mouse.move(90, 100)
  await page.mouse.up()
  assert.equal((await state()).style, '11px 4px')
  assert.equal(await page.evaluate(() => box.style.touchAction), '')
  await page.evaluate(() =>
    window.api.updateOptions({ mode: 'controlled', position: { x: 10, y: 20 } }),
  )
  assert.equal((await state()).style, '11px 4px')
  assert.equal(await page.evaluate(() => box.style.touchAction), 'none')
  await page.evaluate(() => window.api.updateOptions({ mode: 'auto' }))
  assert.deepEqual(
    await page.evaluate(() => [box.getBoundingClientRect().left, box.getBoundingClientRect().top]),
    [41, 44],
  )
  await page.evaluate(() => window.api.destroy())
  assert.equal((await state()).style, '11px 4px')
  assert.equal(await page.evaluate(() => box.style.touchAction), '')
  assert.equal((await state()).phase, 'destroyed')
})
test('a live selector binds and removes instances once and disposes plugins in reverse order', async () => {
  await page.evaluate(() => {
    window.pluginLog = []
    const plugin = (name: string, priority: number): DragPlugin => ({
      name,
      priority,
      install(api) {
        window.pluginLog.push([name, api.element.id])
        return () => window.pluginLog.push([`-${name}`, api.element.id])
      },
    })
    window.group = lib.drag('button', { live: true, plugins: [plugin('b', 1), plugin('a', 10)] })
    window.group.use(plugin('a', 1))
    window.group.on('change', () => clicks++)
    const other = box.cloneNode()
    if (!(other instanceof HTMLButtonElement)) throw new Error('Expected a cloned button')
    other.id = 'other'
    outer.append(other)
  })
  assert.equal(await page.evaluate(() => window.group.length), 2)
  await page.evaluate(() => {
    window.group.moveBy({ x: 0, y: 2 })
    box.remove()
  })
  assert.deepEqual(
    await page.evaluate(() => [window.group.at(0)?.element.id, window.group.length, clicks]),
    ['other', 1, 2],
  )
  await page.evaluate(() => {
    window.group.destroy()
    window.group.destroy()
    outer.append(box)
  })
  assert.deepEqual(await page.evaluate(() => [window.pluginLog, window.group.length]), [
    [
      ['a', 'box'],
      ['b', 'box'],
      ['a', 'other'],
      ['b', 'other'],
      ['-b', 'box'],
      ['-a', 'box'],
      ['-b', 'other'],
      ['-a', 'other'],
    ],
    0,
  ])
})
test('two touches can cancel, transfer from the current pose, or remain independent on siblings', async () => {
  await page.evaluate(() => {
    window.api = lib.drag(box, { secondPointer: 'cancel', onCancel: (e) => trace.push(e) })
  })
  await touch('Start', [[40, 40]])
  await touch('Move', [[63, 56]])
  await touch('Start', [
    [63, 56],
    [78, 79],
  ])
  assert.deepEqual((await state()).position, { x: 0, y: 0 })
  assert.equal(await page.evaluate(() => trace[0]?.reason), 'second-pointer')
  await touch('End', [])
  await page.evaluate(() =>
    window.api.updateOptions({
      secondPointer: 'takeover',
      onTakeover: (points, pos) => {
        window.data = [points.length, pos]
      },
    }),
  )
  await touch('Start', [[40, 40]])
  await touch('Move', [[64, 57]])
  await touch('Start', [
    [64, 57],
    [78, 79],
  ])
  assert.deepEqual(await page.evaluate(() => window.data), [2, { x: 24, y: 17 }])
  assert.deepEqual((await state()).position, { x: 24, y: 17 })
  await touch('End', [])
  await page.evaluate(() => {
    window.api.reset()
    const other = box.cloneNode()
    if (!(other instanceof HTMLButtonElement)) throw new Error('Expected a cloned button')
    other.id = 'other'
    outer.append(other)
    window.second = lib.drag(other)
  })
  await touch('Start', [
    [40, 40],
    [35, 115],
  ])
  await touch('Move', [
    [50, 50],
    [75, 125],
  ])
  await touch('End', [])
  assert.deepEqual(await page.evaluate(() => [window.api.position, window.second.position]), [
    { x: 10, y: 10 },
    { x: 40, y: 10 },
  ])
})
test('resize, animation, disable, pause and reduced motion follow runtime options', async () => {
  await page.evaluate(() => {
    window.api = lib.drag(box, { bounds: 'parent', inertia: true, onSettled: (e) => trace.push(e) })
  })
  await page.evaluate(() => {
    window.api.moveTo({ x: 500, y: 500 })
  })
  assert.deepEqual((await state()).position, { x: 240, y: 140 })
  await page.evaluate(() => {
    outer.style.height = '100px'
  })
  await page.waitForFunction(() => window.api.position.y === 40, undefined, { timeout: 1500 })
  await page.evaluate(() => {
    window.api.reset()
    window.api.disable()
  })
  await start()
  await page.mouse.move(120, 100)
  await page.mouse.up()
  assert.deepEqual((await state()).position, { x: 0, y: 0 })
  await page.evaluate(() => window.api.enable())
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  )
  await start()
  await page.mouse.move(55, 55, { steps: 3 })
  await page.mouse.up()
  assert.deepEqual((await state()).position, { x: 15, y: 15 })
  assert.equal((await state()).phase, 'idle')
  await page.evaluate(() =>
    window.api.updateOptions({ reducedMotion: false, inertia: { friction: 8 } }),
  )
  await start(60, 60)
  await page.mouse.move(120, 60, { steps: 5 })
  await page.mouse.up()
  await page.waitForFunction(() => window.api.position.x > 75)
  await page.evaluate(() => window.api.pause())
  const paused = (await state()).position
  await page.evaluate(
    () => new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))),
  )
  assert.deepEqual((await state()).position, paused)
  await page.evaluate(() => window.api.resume())
  await page.waitForFunction(() => window.api.phase === 'idle', undefined, { timeout: 3500 })
})

test('implicit touch capture on a nested canvas can transfer to its draggable host', async () => {
  await page.evaluate(() => {
    const canvas = document.createElement('canvas')
    box.replaceChildren(canvas)
    canvas.style.cssText = 'display:block;width:100%;height:100%'
    window.api = lib.drag(box, { onCancel: (e) => trace.push(e) })
  })
  await touch('Start', [[40, 40]])
  await touch('Move', [[60, 62]])
  await touch('Move', [[82, 90]])
  await touch('Move', [[110, 139]])
  await touch('End', [])
  assert.deepEqual((await state()).events, [])
  assert.deepEqual((await state()).position, { x: 70, y: 99 })
})

test('an activated handoff neither loses a tiny residual nor cancels a newer target session', async () => {
  const result = await page.evaluate(() => {
    const trace: (number | 'tap')[] = []
    const other = lib.drag(outer, {
      deadZone: 12,
      onTap: () => trace.push('tap'),
      onRelease: (e) => trace.push(e.velocity.x),
    })
    const source = lib.drag(box, {
      bounds: { left: 0, top: 0, right: 40, bottom: 50 },
      handoff: { target: other },
    })
    const at = (x: number, time: number, id = 1): DragInput => ({
      x,
      y: 0,
      id,
      time,
      pointerType: 'touch',
    })
    source.session.down(at(0, 1))
    source.session.move(at(42, 21))
    source.session.up(at(42, 22))
    const first = other.position.x
    source.session.down(at(42, 30))
    source.session.move(at(58, 50))
    other.cancel()
    other.session.down(at(0, 60, 2))
    other.session.move(at(30, 80, 2))
    source.session.move(at(68, 90))
    source.cancel('second-pointer')
    const value = { first, trace, last: other.position.x, phase: other.phase }
    source.destroy()
    other.destroy()
    return value
  })
  assert.equal(result.first, 2)
  assert.ok(typeof result.trace[0] === 'number' && result.trace[0] > 0)
  assert.equal(result.last, 32)
  assert.equal(result.phase, 'dragging')
})

test('release does not detach interruption handlers before animation settles', async () => {
  const outcomes = await page.evaluate(async () => {
    const trace: (string | undefined)[] = []
    const outcomes = []
    for (const reason of ['blur', 'pagehide', 'escape', 'hidden', 'detached']) {
      const node = document.createElement('button')
      document.body.append(node)
      const api = lib.drag(node, { inertia: true, onCancel: (e) => trace.push(e.reason) })
      const pointer = (type: string, x: number) =>
        node.dispatchEvent(new PointerEvent(type, { pointerId: 1, bubbles: true, clientX: x }))
      pointer('pointerdown', 0)
      await new Promise((resolve) => setTimeout(resolve, 8))
      pointer('pointermove', 30)
      pointer('pointerup', 30)
      const phase = api.phase
      if (reason === 'escape') window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      else if (reason === 'hidden') {
        Object.defineProperty(document, 'hidden', { value: true, configurable: true })
        document.dispatchEvent(new Event('visibilitychange'))
        Reflect.deleteProperty(document, 'hidden')
      } else if (reason === 'detached') {
        node.remove()
        await Promise.resolve()
      } else window.dispatchEvent(new Event(reason))
      outcomes.push([reason, phase, api.phase, trace.pop(), api.position.x] as const)
      api.destroy()
      node.remove()
    }
    return outcomes
  })
  for (const [reason, start, end, actual, x] of outcomes) {
    assert.equal(start, 'inertia', reason)
    assert.equal(end, 'idle', reason)
    assert.equal(actual, reason)
    assert.equal(x, 0)
  }
})

test('group removal delivers the same cancel to listeners and always tears down all plugins', async () => {
  const result = await page.evaluate(() => {
    const trace: (string | undefined)[] = []
    const group = lib.drag([box, outer])
    group.on('cancel', (e) => trace.push(e.reason))
    group.use({ name: 'first', install: (c) => () => trace.push(c.element.id) })
    group.use({
      name: 'bad',
      install: () => () => {
        throw Error('cleanup')
      },
    })
    const first = group.at(0)
    if (!first) throw new Error('Expected a group member')
    first.session.down({ x: 0, y: 0, time: 1 })
    try {
      group.destroy()
    } catch (e) {
      trace.push(e instanceof Error ? e.message : String(e))
    }
    group.destroy()
    return { trace, length: group.length }
  })
  assert.ok(result.trace.includes('destroyed'))
  assert.ok(result.trace.includes('outer'))
  assert.ok(result.trace.includes('box'))
  assert.equal(result.length, 0)
})

test('live removal emits a single cancel for the active group member', async () => {
  const result = await page.evaluate(async () => {
    const trace: (string | undefined)[] = []
    const group = lib.drag('#box', { live: true })
    group.on('cancel', (e) => trace.push(e.reason))
    const first = group.at(0)
    if (!first) throw new Error('Expected a group member')
    first.session.down({ x: 0, y: 0, time: 1 })
    box.remove()
    await Promise.resolve()
    group.destroy()
    return trace
  })
  assert.deepEqual(result, ['destroyed'])
})

test('repeated equivalent handoff options preserve the target and floating point noise never starts it', async () => {
  const value = await page.evaluate(() => {
    const trace: (string | undefined)[] = []
    const target = lib.drag(outer, {
      onCancel: (e) => trace.push(e.reason),
      onDown: () => trace.push('start'),
    })
    const opts = (): WebDragOptions => ({ handoff: { target, axis: 'x' } })
    const src = lib.drag(box, { ...opts(), sensitivity: 0.1 })
    const at = (x: number, time: number) => ({ x, y: 0, time })
    src.session.down(at(0, 0))
    src.session.move(at(3, 1))
    src.session.up(at(4, 2))
    src.updateOptions({ sensitivity: 1, bounds: { left: 0, right: 5, top: 0, bottom: 5 } })
    src.session.down(at(0, 10))
    src.session.move(at(15, 20))
    src.updateOptions(opts())
    src.session.move(at(25, 30))
    src.session.up(at(25, 40))
    const x = target.position.x
    src.destroy()
    target.destroy()
    return { trace, x }
  })
  assert.deepEqual(value.trace, ['start'])
  assert.ok(Math.abs(value.x - 20.4) < 1e-6)
})

test('invalid runtime bounds do not poison later updates', async () => {
  const result = await page.evaluate(() => {
    const control = lib.drag(box, { axis: 'x' })
    let failures = 0
    try {
      control.updateOptions({ axis: 'y', bounds: { left: 0, right: -10, top: 0, bottom: 0 } })
    } catch {
      failures++
    }
    try {
      control.updateOptions({ sensitivity: 1.5 })
    } catch {
      failures++
    }
    const value = box.style.touchAction
    control.destroy()
    return { failures, value }
  })
  assert.deepEqual(result, { failures: 1, value: 'pan-y' })
})

test('an empty cancellation reason cancels both sides of a handoff without committing', async () => {
  const result = await page.evaluate(() => {
    const target = lib.drag(outer)
    const source = lib.drag(box, {
      bounds: { left: 0, top: 0, right: 50, bottom: 50 },
      handoff: { target },
    })
    const outcomes = [source, target].map((control) => {
      const events: [DragEvent['type'], string | undefined, boolean][] = []
      for (const type of ['cancel', 'release', 'settled'] as const)
        control.on(type, (e) => events.push([e.type, e.reason, e.commit]))
      return events
    })
    source.session.down({ x: 0, y: 0, time: 0 })
    source.session.move({ x: 80, y: 0, time: 10 })
    const before = [source.position.x, target.position.x]
    source.cancel('')
    const after = [source.position.x, target.position.x]
    source.destroy()
    target.destroy()
    return { before, after, outcomes }
  })
  assert.deepEqual(result.before, [50, 30])
  assert.deepEqual(result.after, [0, 0])
  assert.deepEqual(result.outcomes, [[['cancel', '', false]], [['cancel', '', false]]])
})

test('synthetic pen pressure reaches public drag events, including zero and the browser default', async () => {
  const samples = await page.evaluate(() => {
    const control = lib.drag(box)
    const trace: [DragEvent['type'], DragEvent['pointerType'], number | undefined][] = []
    for (const type of ['down', 'dragMove', 'release'] as const)
      control.on(type, (e) => trace.push([e.type, e.pointerType, e.input.pressure]))
    const send = (type: string, clientX: number, options: PointerEventInit) =>
      box.dispatchEvent(
        new PointerEvent(type, { pointerId: 7, pointerType: 'pen', clientX, ...options }),
      )
    send('pointerdown', 0, { pressure: 0.25 })
    send('pointermove', 5, { pressure: 0.75 })
    send('pointermove', 9, { pressure: 0 })
    send('pointerup', 9, {})
    control.destroy()
    return trace
  })
  assert.deepEqual(samples, [
    ['down', 'pen', 0.25],
    ['dragMove', 'pen', 0.75],
    ['dragMove', 'pen', 0],
    ['release', 'pen', 0],
  ])
})

test('restarting inside onCancel cancels the old recipient before accepting another contact', async () => {
  const result = await page.evaluate(() => {
    const at = (x: number, time: number, id: number) => ({ x, y: 0, time, id })
    const reasons: (string | undefined)[] = []
    const target = lib.drag(outer, { onCancel: (event) => reasons.push(event.reason) })
    const source = lib.drag(box, {
      bounds: { left: 0, top: 0, right: 50, bottom: 50 },
      handoff: { target },
      onCancel: () => source.session.down(at(10, 20, 2)),
    })
    source.session.down(at(0, 0, 1))
    source.session.move(at(80, 10, 1))
    source.cancel('')
    const next = source.session.phase
    source.session.up(at(10, 22, 2))
    const final = [source.session.phase, target.session.phase, target.position.x]
    source.destroy()
    target.destroy()
    return { next, final, reasons }
  })
  assert.deepEqual(result, { next: 'pending', final: ['idle', 'idle', 0], reasons: [''] })
})

test('a recipient restarting the source sees its restored position and the original cancellation', async () => {
  const result = await page.evaluate(() => {
    const at = (x: number, time: number, id: number) => ({ x, y: 0, time, id })
    const events: ['source' | 'target', string | undefined][] = []
    const target = lib.drag(outer, {
      onCancel(event) {
        events.push(['target', event.reason])
        source.session.down(at(10, 20, 2))
      },
    })
    const source = lib.drag(box, {
      bounds: { left: 0, top: 0, right: 50, bottom: 50 },
      handoff: { target },
      onCancel: (event) => events.push(['source', event.reason]),
    })
    const before = box.style.translate
    source.session.down(at(0, 0, 1))
    source.session.move(at(80, 10, 1))
    const moved = box.style.translate !== before
    source.cancel('')
    const next = source.session.phase
    source.session.up(at(10, 22, 2))
    const after = [source.position.x, box.style.translate === before, target.position.x]
    source.destroy()
    target.destroy()
    return { moved, next, after, events }
  })
  assert.deepEqual(result, {
    moved: true,
    next: 'pending',
    after: [0, true, 0],
    events: [
      ['source', ''],
      ['target', ''],
    ],
  })
})

test('a new handoff started inside onCancel survives the old cleanup', async () => {
  const result = await page.evaluate(() => {
    const at = (x: number, time: number, id: number) => ({ x, y: 0, time, id })
    const events: (string | undefined)[] = []
    const target = lib.drag(outer, { onCancel: (event) => events.push(event.reason) })
    const source = lib.drag(box, {
      bounds: { left: 0, top: 0, right: 50, bottom: 50 },
      handoff: { target },
      onCancel() {
        source.session.down(at(0, 20, 2))
        source.session.move(at(90, 21, 2))
      },
    })
    source.session.down(at(0, 0, 1))
    source.session.move(at(80, 10, 1))
    source.cancel('switch')
    const next = [target.position.x, target.session.phase]
    source.session.up(at(90, 22, 2))
    const final = [source.position.x, target.position.x, target.session.phase]
    source.destroy()
    target.destroy()
    return { next, final, events }
  })
  assert.deepEqual(result, { next: [40, 'dragging'], final: [50, 40, 'idle'], events: ['switch'] })
})
