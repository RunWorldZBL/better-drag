import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createGestures,
  type GestureEvent,
  type GestureOptions,
  gesturePreset,
} from '../packages/gestures/src/index.ts'

function watch(options: GestureOptions = {}) {
  const events: GestureEvent[] = []
  const g = createGestures({ ...options, onGesture: (e) => events.push(e) })
  function send(type: 'down' | 'move' | 'up', x: number, y: number, time: number, id = 1) {
    g.input({ type, id, x, y, time })
  }
  return { g, events, send, phases: () => events.map((e) => `${e.name}/${e.phase}`) }
}

test('a touch pan crosses the threshold, returns to the origin and releases once', () => {
  const { events, send, phases } = watch()
  send('down', 30, 20, 0)
  send('move', 33, 24, 10)
  assert.equal(events.length, 0)
  send('move', 39, 32, 20)
  assert.deepEqual(events[0]?.translation, { x: 9, y: 12 })
  send('move', 30, 20, 30)
  send('up', 30, 20, 31)
  send('up', 30, 20, 33)
  assert.deepEqual(phases(), ['pan/start', 'pan/update', 'pan/end'])
})

test('one finger to two to one keeps the focal point under the remaining finger', () => {
  const { events, send } = watch({ recognizers: ['transform', 'pinch', 'rotate'] })
  send('down', 10, 0, 0)
  send('move', 20, 0, 10)
  send('down', 40, 0, 12, 2)
  send('move', 20, 40, 20, 2)
  send('up', 20, 0, 22)
  send('move', 25, 44, 32, 2)
  send('up', 25, 44, 33, 2)
  const transforms = events.filter((e) => e.name === 'transform')
  const final = transforms.at(-1)
  assert.equal(final?.phase, 'end')
  assert.equal(final.scale, 2)
  assert.equal(final.rotation, 90)
  assert.deepEqual(final.translation, { x: 5, y: 24 })
  assert.ok(Math.abs(final.transform.x - 25) < 1e-9)
  assert.ok(Math.abs(final.transform.y + 16) < 1e-9)
  for (const name of ['pinch', 'rotate'])
    assert.deepEqual(
      events.filter((e) => e.name === name).map((e) => e.phase),
      ['start', 'end'],
    )
})

test('an inward left-edge swipe can be a flick, a stalled release cannot', () => {
  const { events, send, phases } = watch({
    recognizers: [{ name: 'edge', edge: 'left', inset: 15 }, 'swipe', 'flick'],
  })
  send('down', 12, 10, 0)
  send('move', 52, 10, 30)
  send('up', 72, 10, 40)
  assert.deepEqual(phases(), ['edge/start', 'edge/end', 'swipe/end', 'flick/end'])
  assert.equal(events.at(-1)?.direction, 'right')
  assert.equal(events.at(-1)?.speed, 1500)
  events.length = 0
  send('down', 40, 10, 100)
  send('move', 100, 10, 155)
  send('up', 100, 10, 350)
  assert.deepEqual(phases(), ['swipe/end'])
  assert.equal(events[0]?.speed, 0)
})

test('manual time triggers a hold once, motion before activation permanently disqualifies tap and hold', () => {
  const { g, events, send, phases } = watch({
    recognizers: ['tap', { name: 'longPress', delay: 300 }],
  })
  send('down', 0, 0, 0)
  g.advance(299)
  assert.deepEqual(phases(), [])
  g.advance(300)
  assert.deepEqual(phases(), ['longPress/start'])
  send('up', 0, 0, 320)
  send('down', 0, 0, 400)
  send('move', 7, 0, 410)
  send('up', 0, 0, 430)
  send('down', 0, 0, 600)
  send('up', 1, 1, 650)
  assert.deepEqual(phases(), ['longPress/start', 'longPress/end', 'tap/end'])
  assert.equal(events[0]?.duration, 300)
})

test('exclusive double tap defers a matching single tap, but distant taps resolve separately', () => {
  const { g, send, phases } = watch({ mode: 'exclusive', recognizers: ['doubleTap', 'tap'] })
  function tap(x: number, time: number) {
    send('down', x, 0, time)
    send('up', x, 0, time + 20)
  }
  tap(50, 0)
  assert.deepEqual(phases(), [])
  tap(53, 220)
  assert.deepEqual(phases(), ['doubleTap/end'])
  tap(100, 400)
  tap(135, 500)
  assert.deepEqual(phases(), ['doubleTap/end', 'tap/end'])
  g.advance(820)
  assert.deepEqual(phases(), ['doubleTap/end', 'tap/end', 'tap/end'])
  assert.equal(g.nextDeadline(), undefined)
})

test('race locks the first owner, exclusive lets a higher priority rule take over and cancel on condition loss', () => {
  for (const mode of ['race', 'exclusive'] as const) {
    let enabled = true
    const { events, send, phases } = watch({
      mode,
      recognizers: [
        'pan',
        {
          name: 'custom',
          priority: 10,
          when: () => enabled,
          recognize: (f) => f.translation.y >= 20,
        },
      ],
    })
    send('down', 0, 0, 0)
    send('move', 0, 12, 10)
    send('move', 0, 25, 20)
    enabled = false
    send('move', 0, 28, 30)
    send('up', 0, 29, 40)
    if (mode === 'race')
      assert.deepEqual(phases(), ['pan/start', 'pan/update', 'pan/update', 'pan/end'])
    else {
      assert.deepEqual(phases(), [
        'pan/start',
        'pan/cancel',
        'custom/start',
        'custom/cancel',
        'pan/start',
        'pan/end',
      ])
      assert.equal(events[1]?.reason, 'preempted')
      assert.equal(events[3]?.reason, 'condition')
    }
  }
})

test('a sequence hands off a hold to pan only after the hold activates', () => {
  const { g, send, phases } = watch({ mode: 'sequence', recognizers: ['longPress', 'pan'] })
  send('down', 0, 0, 0)
  send('move', 10, 0, 10)
  send('up', 10, 0, 20)
  assert.deepEqual(phases(), [])
  send('down', 0, 0, 100)
  g.advance(600)
  send('move', 10, 0, 620)
  send('up', 12, 0, 630)
  assert.deepEqual(phases(), ['longPress/start', 'longPress/end', 'pan/start', 'pan/end'])
})

test('independent contacts release in either order and only report their own translation', () => {
  const { events, send } = watch({ recognizers: ['multi'] })
  send('down', 10, 10, 0, 7)
  send('down', 30, 30, 1, 8)
  send('move', 50, 31, 10, 8)
  send('up', 10, 11, 11, 7)
  send('up', 59, 33, 12, 8)
  assert.deepEqual(
    events.map((e) => [e.id, e.phase, e.translation.x, e.translation.y]),
    [
      [7, 'start', 0, 0],
      [8, 'start', 0, 0],
      [8, 'update', 20, 1],
      [7, 'end', 0, 1],
      [8, 'end', 29, 3],
    ],
  )
})

test('wheel zoom preserves its cursor anchor without entering a contact stream', () => {
  const { g, events, send, phases } = watch({
    recognizers: ['pan', { name: 'wheel', sensitivity: 0.01 }],
  })
  send('down', 10, 20, 0)
  g.input({ type: 'wheel', x: 100, y: 70, deltaX: 0, deltaY: -10, time: 1, ctrlKey: true })
  send('up', 20, 20, 50)
  assert.deepEqual(phases(), ['wheel/end', 'pan/start', 'pan/end'])
  const zoom = events[0]
  assert.ok(zoom && zoom.scale > 1)
  assert.equal(zoom.transform.x + zoom.scale * 100, 100)
  assert.equal(zoom.transform.y + zoom.scale * 70, 70)
  assert.equal(zoom.delta.y, -10)
})

test('cancel clears timers and contacts, destroy in an observer prevents stale events', () => {
  const { g, events, send, phases } = watch({
    recognizers: ['multi', 'pan', 'longPress', 'doubleTap'],
  })
  send('down', 0, 0, 0)
  assert.equal(g.nextDeadline(), 500)
  g.cancel('interrupted')
  assert.equal(g.nextDeadline(), undefined)
  g.advance(550)
  send('up', 10, 0, 555)
  assert.deepEqual(phases(), ['multi/start', 'multi/cancel'])
  assert.equal(events[1]?.reason, 'interrupted')
  const collected: string[] = []
  const instance = createGestures({
    recognizers: ['pan', 'transform'],
    onGesture(e) {
      collected.push(`${e.name}/${e.phase}`)
      if (e.phase === 'start') instance.destroy()
    },
  })
  instance.input({ type: 'down', id: 4, x: 0, y: 0, time: 0 })
  instance.input({ type: 'move', id: 4, x: 8, y: 0, time: 8 })
  instance.input({ type: 'up', id: 4, x: 9, y: 0, time: 9 })
  assert.deepEqual(collected, ['pan/start', 'pan/cancel'])
})

test('reject invalid rule and sample data and recover from a throwing observer', () => {
  assert.throws(
    () => createGestures({ recognizers: [{ name: 'longPress', delay: -1 }] }),
    RangeError,
  )
  assert.throws(() => createGestures({ recognizers: ['custom'] }), TypeError)
  let fail = true
  const events: string[] = []
  const g = createGestures({
    onGesture: (e) => {
      if (fail) {
        fail = false
        throw new Error('observer')
      }
      events.push(e.phase)
    },
  })
  assert.throws(() => g.input({ type: 'down', id: 1, x: NaN, y: 2, time: 1 }), RangeError)
  g.input({ type: 'down', id: 1, x: 0, y: 0, time: 2 })
  assert.throws(() => g.input({ type: 'move', id: 1, x: 8, y: 0, time: 3 }), /observer/)
  g.input({ type: 'down', id: 1, x: 20, y: 0, time: 4 })
  g.input({ type: 'up', id: 1, x: 28, y: 0, time: 6 })
  assert.deepEqual(events, ['start', 'end'])
  assert.throws(() => g.advance(5), RangeError)
})

test('preset choices are isolated and support common hold and tap workflows', () => {
  const press = watch(gesturePreset('holdThenPan'))
  press.send('down', 0, 0, 0)
  press.g.advance(500)
  press.send('move', 15, 0, 520)
  assert.deepEqual(press.phases(), ['longPress/start', 'longPress/end', 'pan/start'])
  const taps = watch(gesturePreset('tapOrDoubleTap'))
  taps.send('down', 0, 0, 0)
  taps.send('up', 0, 0, 10)
  assert.deepEqual(taps.phases(), [])
  taps.g.advance(310)
  assert.deepEqual(taps.phases(), ['tap/end'])
  const viewport = watch(gesturePreset('viewport'))
  viewport.send('down', 0, 0, 0)
  viewport.send('move', 15, 0, 20)
  assert.deepEqual(viewport.phases(), ['transform/start'])
})

test('a lower custom pan threshold suppresses tap even after returning to zero', () => {
  const { send, phases } = watch({
    recognizers: [{ name: 'pan', threshold: 1 }, 'tap', 'doubleTap'],
  })
  send('down', 0, 0, 0)
  send('move', 2, 0, 10)
  send('up', 0, 0, 20)
  assert.deepEqual(phases(), ['pan/start', 'pan/end'])
})

test('a replacement second contact must move before pinch or rotation can reactivate', () => {
  const { send, phases, events } = watch({ recognizers: ['pinch', 'rotate'] })
  send('down', 0, 0, 0)
  send('down', 10, 0, 1, 2)
  send('move', 0, 20, 2, 2)
  send('up', 0, 20, 3, 2)
  send('down', 20, 0, 4, 3)
  send('move', 20, 0, 5, 3)
  assert.deepEqual(phases(), ['pinch/start', 'rotate/start', 'pinch/end', 'rotate/end'])
  send('move', 40, 0, 6, 3)
  assert.equal(events.at(-1)?.name, 'pinch')
  assert.equal(events.at(-1)?.scale, 4)
})

test('an expired tap can tear down all streams before a new sample is processed', () => {
  for (const action of ['destroy', 'cancel'] as const) {
    const events: string[] = []
    const g = createGestures({
      mode: 'exclusive',
      recognizers: [
        'doubleTap',
        'tap',
        'multi',
        { name: 'custom', recognize: (f) => f.time >= 310 },
      ],
      onGesture(e) {
        events.push(`${e.name}/${e.phase}`)
        if (e.name === 'tap') g[action]()
      },
    })
    g.input({ type: 'down', id: 1, x: 0, y: 0, time: 0 })
    g.input({ type: 'up', id: 1, x: 0, y: 0, time: 10 })
    g.input({ type: 'down', id: 2, x: 0, y: 0, time: 310 })
    assert.deepEqual(events, ['multi/start', 'multi/end', 'tap/end'])
    assert.equal(g.nextDeadline(), undefined)
  }
})

test('a cancellation after a timer retains elapsed time even without a pointer move', () => {
  const { g, events, send } = watch({ recognizers: ['longPress', 'multi'] })
  send('down', 10, 2, 35)
  g.advance(535)
  g.cancel()
  assert.deepEqual(
    events.filter((e) => e.phase === 'cancel').map((e) => [e.name, e.time, e.duration]),
    [
      ['longPress', 535, 500],
      ['multi', 535, 500],
    ],
  )
  assert.equal(events.at(-2)?.source, 'timer')
})

test('each double tap has its own radius and exclusive time limit regardless of order', () => {
  const strict = { name: 'doubleTap', key: 'strict', radius: 3, interval: 60 } as const
  const wide = { name: 'doubleTap', key: 'wide', radius: 24, interval: 300 } as const
  for (const recognizers of [
    [strict, wide],
    [wide, strict],
  ]) {
    for (const [x, gap] of [
      [12, 150],
      [12, 50],
      [1, 60],
    ] as const) {
      const { send, events } = watch({ recognizers })
      send('down', 0, 0, 0)
      send('up', 0, 0, 10)
      send('down', x, 0, gap)
      send('up', x, 0, gap + 10)
      assert.deepEqual(
        events.map((e) => e.key),
        ['wide'],
      )
      send('down', x, 0, gap + 20)
      send('up', x, 0, gap + 30)
      assert.deepEqual(
        events.map((e) => e.key),
        ['wide', 'strict'],
      )
    }
  }
})

test('exclusive taps stay deferred until the last eligible double tap expires and resolve once', () => {
  const { g, send, events } = watch({
    mode: 'exclusive',
    recognizers: [
      { name: 'doubleTap', key: 'strict', radius: 3, interval: 60 },
      { name: 'doubleTap', key: 'wide', radius: 24, interval: 300 },
      'tap',
    ],
  })
  send('down', 0, 0, 0)
  send('up', 0, 0, 10)
  assert.equal(g.nextDeadline(), 70)
  g.advance(70)
  assert.equal(g.nextDeadline(), 310)
  assert.equal(events.length, 0)
  send('down', 12, 0, 150)
  send('up', 12, 0, 160)
  assert.equal(g.nextDeadline(), undefined)
  send('down', 0, 0, 170)
  send('up', 0, 0, 180)
  g.advance(480)
  assert.deepEqual(
    events.map((e) => [e.key, e.time]),
    [
      ['wide', 160],
      ['tap', 180],
    ],
  )
})

test('a condition that tears down its binding prevents remaining predicates and wheel dispatch', () => {
  for (const wheel of [false, true]) {
    const calls: string[] = []
    const g = createGestures({
      recognizers: [
        {
          name: wheel ? 'wheel' : 'tap',
          when: () => {
            calls.push('condition')
            g.destroy()
            return true
          },
        },
        {
          name: 'custom',
          recognize: () => {
            calls.push('predicate')
            return true
          },
        },
      ],
      onGesture: () => calls.push('gesture'),
    })
    if (wheel) g.input({ type: 'wheel', x: 0, y: 0, time: 1, deltaX: 1, deltaY: 0 })
    else g.input({ type: 'down', x: 0, y: 0, time: 1, id: 1 })
    assert.deepEqual(calls, ['condition'])
    assert.equal(g.nextDeadline(), undefined)
  }
})

test('nested input from a completion observer begins a fresh gesture after all observers finish', () => {
  const events: string[] = []
  const g = createGestures({
    recognizers: ['multi', 'pan', 'transform'],
    onGesture(e) {
      events.push(`${e.name}/${e.phase}`)
      if (e.name === 'multi' && e.phase === 'end' && e.time === 10)
        g.input({ type: 'down', id: 1, x: 40, y: 0, time: 11 })
    },
  })
  g.input({ type: 'down', id: 1, x: 0, y: 0, time: 0 })
  g.input({ type: 'up', id: 1, x: 20, y: 0, time: 10 })
  g.input({ type: 'up', id: 1, x: 41, y: 0, time: 20 })
  assert.deepEqual(events, [
    'multi/start',
    'multi/end',
    'pan/start',
    'pan/end',
    'transform/start',
    'transform/end',
    'multi/start',
    'multi/end',
  ])
})

test('a new pair gets fresh thresholds without losing the cumulative transform', () => {
  const { send, events, phases } = watch({
    recognizers: [
      { name: 'pinch', threshold: 0.5 },
      { name: 'rotate', threshold: 120 },
    ],
  })
  send('down', 0, 0, 0)
  send('down', 100, 0, 1, 2)
  send('move', 0, 140, 2, 2)
  send('down', 100, 140, 3, 3)
  send('up', 0, 0, 4)
  send('move', 110, 140, 5, 3)
  send('move', 0, 250, 6, 3)
  assert.deepEqual(phases(), [])

  // A spectator leaving must not reset the current pair's 1.1x and 90 degrees.
  send('down', 80, 80, 7, 4)
  send('up', 80, 80, 8, 4)
  send('move', -160, 140, 9, 3)
  assert.deepEqual(phases(), ['pinch/start', 'rotate/start'])
  const frame = events[0]
  assert.ok(frame && Math.abs(frame.pairScale - 1.6) < 1e-9)
  assert.equal(frame.pairRotation, 180)
  assert.ok(Math.abs(frame.scale - 2.24) < 1e-9)
  assert.equal(frame.rotation, 270)
})
