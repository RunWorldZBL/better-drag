import assert from 'node:assert/strict'
import test from 'node:test'
import { createDragSession, type DragEvent, type DragOptions } from '../packages/core/src/index.ts'

const point = (x: number) => ({ x, y: 0 })
const at = (x: number, time: number) => ({ ...point(x), time })
const bounds = (right: number) => ({ left: 0, right, top: 0, bottom: 50 })

test('origin retains the requested construction coordinates across clipping and option updates', () => {
  const position = point(80)
  const session = createDragSession({ position, bounds: bounds(40) })
  position.x = 90
  assert.equal(session.position.x, 40)
  assert.deepEqual(session.origin, point(80))
  session.updateOptions({ position: point(30), bounds: bounds(200) })
  session.reset()
  assert.deepEqual(session.position, point(80))
  assert.deepEqual(createDragSession().origin, point(0))
})

test('only a transferred press skips both activation gates on the first nonzero sample', () => {
  const events: string[] = []
  const session = createDragSession({
    threshold: 10,
    deadZone: 20,
    onDragStart: (e) => events.push(e.type),
    onTap: (e) => events.push(e.type),
  })
  session.down({ ...at(0, 0), transferred: true })
  assert.equal(session.move(at(0, 1)), false)
  session.rebase(at(30, 2))
  assert.equal(session.move(at(31, 3)), true)
  session.up(at(31, 4))
  session.down(at(0, 5))
  assert.equal(session.move({ ...at(1, 6), transferred: true }), false)
  session.up(at(1, 7))
  session.down({ ...at(0, 8), transferred: true })
  assert.equal(session.up(at(1, 9)), true)
  assert.deepEqual(events, ['dragStart', 'tap', 'dragStart'])
  assert.deepEqual(session.position, point(2))
})

test('nested writes replace the stale change without swallowing the final release', () => {
  for (const method of ['moveTo', 'moveBy', 'updateOptions'] as const) {
    const seen: number[] = []
    const terminal: string[] = []
    const s = createDragSession({
      onChange(e) {
        if (e.x !== 10) return
        if (method === 'moveTo') s.moveTo(point(20))
        if (method === 'moveBy') s.moveBy(point(10))
        if (method === 'updateOptions') s.updateOptions({ position: point(20) })
      },
      onSettled: (e) => terminal.push(e.type),
    })
    s.on('change', (e) => seen.push(e.x))
    s.on('*', (e) => {
      if (e.type === 'change') assert.equal(e.x, s.position.x)
    })
    s.down(at(0, 0))
    assert.ok(s.up(at(10, 10)))
    assert.deepEqual(seen, [20])
    assert.deepEqual(terminal, ['settled'])
    assert.equal(s.phase, 'idle')
  }
})

test('reflecting a controlled position in any motion phase leaves the animation running', () => {
  const options: DragOptions[] = [
    { inertia: true },
    { bounce: true, bounds: bounds(8) },
    { snap: 16 },
  ]
  for (const config of options) {
    const events: string[] = []
    const s = createDragSession({
      ...config,
      onChange(e) {
        s.updateOptions({ position: { ...e.position } })
        s.moveTo({ ...s.position })
        s.moveBy(point(0))
      },
      onRelease: (e) => s.updateOptions({ position: { ...e.position } }),
      onCancel: (e) => events.push(e.type),
      onSettled: (e) => events.push(e.type),
    })
    s.down(at(0, 0))
    s.up(at(10, 10))
    assert.equal(s.animating, true)
    assert.equal(s.tick(26), true)
    s.tick(6010)
    assert.deepEqual(events, ['settled'])
    assert.equal(s.phase, 'idle')
  }
})

test('restore preserves the real starting position while applying updated bounds and constraints', () => {
  for (const patch of [
    { bounds: bounds(40) },
    { constrain: (p: { x: number }) => point(Math.min(p.x, 40)) },
  ]) {
    const events: DragEvent[] = []
    const s = createDragSession({
      position: point(80),
      bounds: bounds(100),
      onCancel: (e) => events.push(e),
    })
    s.down(at(0, 0))
    s.move(at(-20, 10))
    s.updateOptions(patch)
    assert.equal(s.position.x, 40)
    s.move(at(-25, 20))
    s.cancel('escape')
    assert.deepEqual(s.position, point(40))
    assert.equal(events[0]?.initial.x, 80)
    assert.equal(events[0]?.delta.x, 5)
    assert.equal(events[0]?.commit, false)
  }
})

test('motion option changes in a final frame cannot settle twice', () => {
  for (const phase of ['inertia', 'snap', 'bounce']) {
    const seen: string[] = []
    const s = createDragSession({
      ...(phase === 'inertia'
        ? { inertia: { maxDuration: 5 } }
        : phase === 'snap'
          ? { snap: 16 }
          : { bounce: true, bounds: bounds(8) }),
      onChange: (e) => {
        if (e.phase !== phase) return
        if (phase === 'inertia') s.updateOptions({ inertia: false })
        else if (phase === 'snap') s.updateOptions({ snap: false })
        else s.updateOptions({ bounce: false })
      },
      onSettled: (e) => seen.push(e.type),
    })
    s.down(at(0, 0))
    s.up(at(10, 10))
    s.tick(6010)
    assert.deepEqual(seen, ['settled'], phase)
  }
})

test('new work started in cancellation callbacks supersedes the outer programmatic move', () => {
  const s = createDragSession({
    inertia: true,
    onCancel: () => {
      s.moveTo(point(80))
      s.down(at(0, 30))
    },
  })
  s.down(at(0, 0))
  s.up(at(10, 10))
  s.moveTo(point(50))
  assert.deepEqual(s.position, point(80))
  assert.equal(s.phase, 'pending')
  s.move(at(5, 40))
  assert.deepEqual(s.position, point(85))
})

test('equal render options preserve axis lock and the snap deadline', () => {
  const s = createDragSession({
    axis: 'lock',
    onChange: () => s.updateOptions({ axis: 'lock', position: { ...s.position } }),
  })
  s.down(at(0, 0))
  s.move(at(10, 10))
  s.move({ x: 10, y: 50, time: 20 })
  assert.deepEqual(s.position, point(10))
  const snap = { grid: 16, maxDuration: 30, damping: 0 }
  const t = createDragSession({
    snap,
    onChange: () => t.updateOptions({ snap: { ...snap }, position: { ...t.position } }),
  })
  t.down(at(0, 0))
  t.up(at(10, 10))
  for (let i = 20; i <= 50; i += 10) t.tick(i)
  assert.equal(t.phase, 'idle')
  assert.deepEqual(t.position, point(16))
})

test('a change to motion and bounds still applies if the supplied position projects to the current one', () => {
  const s = createDragSession({ inertia: true })
  s.down(at(0, 0))
  s.up(at(10, 10))
  s.updateOptions({ inertia: false, bounds: bounds(10), position: point(90) })
  assert.equal(s.phase, 'idle')
  assert.deepEqual(s.position, point(10))
})

test('callbacks changing options during an active spring never settle on an obsolete target', () => {
  let switched = false
  const s = createDragSession({
    snap: 16,
    onChange(e) {
      if (e.phase === 'snap' && !switched) {
        switched = true
        s.updateOptions({ snap: 42 })
      }
    },
  })
  s.down(at(0, 0))
  s.up(at(10, 10))
  s.tick(4020)
  s.tick(8100)
  assert.deepEqual(s.position, point(0))
  assert.equal(s.phase, 'idle')
})

test('fractional sensitivity never hands off numerical noise but preserves real subpixel input', () => {
  const recorded: number[] = []
  const s = createDragSession({
    sensitivity: 0.1,
    onDragMove: (e) => recorded.push(e.remaining.x, e.remainingVelocity.x),
  })
  s.down(at(0, 0))
  s.move(at(3, 10))
  s.move(at(4, 20))
  assert.deepEqual(recorded, [0, 0, 0, 0])
  s.updateOptions({ bounds: bounds(0.4) })
  s.move(at(4 + 1e-9, 30))
  assert.ok((recorded[4] ?? 0) > 0)
  assert.ok((recorded[5] ?? 0) > 0)
})

test('an old down cannot claim a replacement contact started by its handler', () => {
  const s = createDragSession({
    onDown(e) {
      if (e.sessionId === 1) {
        s.cancel()
        assert.ok(s.down({ ...at(40, 5), id: 2 }))
      }
    },
  })
  assert.equal(s.down({ ...at(0, 0), id: 1 }), false)
  assert.ok(s.move({ ...at(50, 10), id: 2 }))
  assert.deepEqual(s.position, point(10))
})

test('a final paint reaches subscribers when its callback stops motion without moving again', () => {
  const seen: number[] = []
  const s = createDragSession({
    inertia: true,
    onChange: (e) => {
      if (e.phase === 'inertia') s.updateOptions({ inertia: false })
    },
  })
  s.on('change', (e) => seen.push(e.x))
  s.down(at(0, 0))
  s.up(at(10, 10))
  s.tick(20)
  assert.equal(seen.at(-1), s.position.x)
  assert.equal(s.phase, 'idle')
})

test('reducing inertia duration below elapsed time cannot integrate backwards', () => {
  const s = createDragSession({ inertia: true })
  s.down(at(0, 0))
  s.up(at(10, 10))
  s.tick(50)
  const before = s.position
  s.updateOptions({ inertia: { maxDuration: 5 } })
  s.tick(60)
  assert.deepEqual(s.position, before)
  assert.equal(s.phase, 'idle')
})

test('updated boundaries in release and interruption callbacks govern the final position', () => {
  const events: string[] = []
  const s = createDragSession({
    onRelease: () => s.updateOptions({ bounds: bounds(5) }),
    onSettled: (e) => events.push(e.type),
    onCancel: (e) => events.push(e.type),
  })
  s.down(at(0, 0))
  s.up(at(10, 10))
  assert.deepEqual(s.position, point(5))
  assert.deepEqual(events, ['settled'])
  const t = createDragSession({
    inertia: true,
    onCancel: () => t.updateOptions({ bounds: bounds(15) }),
  })
  t.down(at(0, 0))
  t.up(at(10, 10))
  t.moveTo(point(30))
  assert.deepEqual(t.position, point(15))
})

test('disabling elasticity during direct overscroll enforces the hard edge immediately', () => {
  const s = createDragSession({ bounds: bounds(10), bounce: true })
  s.down(at(0, 0))
  s.move(at(20, 10))
  assert.equal(s.position.x, 13)
  s.updateOptions({ bounce: false })
  assert.equal(s.position.x, 10)
  s.move(at(19, 11))
  assert.equal(s.position.x, 9)
})

test('a throwing or cancelling solver cannot apply a stale frame or leave a stuck animation', () => {
  for (const fail of [false, true]) {
    const seen: string[] = []
    const s = createDragSession({
      inertia: {
        step() {
          if (fail) throw Error('solver')
          s.cancel('abort')
          return { position: point(200), velocity: point(0) }
        },
      },
      onCancel: (e) => seen.push(e.type),
      onSettled: (e) => seen.push(e.type),
    })
    s.down(at(0, 0))
    s.up(at(10, 10))
    if (fail) assert.throws(() => s.tick(30), /solver/)
    else s.tick(30)
    assert.deepEqual(seen, ['cancel'])
    assert.equal(s.animating, false)
    assert.notEqual(s.position.x, 200)
  }
})

test('destroy sends the restoration to subscribed renderers before teardown', () => {
  const values: number[] = []
  const s = createDragSession()
  s.on('change', (e) => values.push(e.x))
  s.down(at(0, 0))
  s.move(at(10, 10))
  s.destroy()
  assert.deepEqual(values, [10, 0])
})

test('cancel restoration never replaces its own initial when a change handler adjusts the result', () => {
  let initial = -1
  const s = createDragSession({
    position: point(80),
    onChange(e) {
      if (e.phase === 'idle' && e.x === 40) s.moveTo(point(30))
    },
    onCancel(e) {
      initial = e.initial.x
    },
  })
  s.down(at(0, 0))
  s.move(at(-60, 10))
  s.updateOptions({ bounds: bounds(40) })
  s.cancel('escape')
  assert.equal(initial, 80)
})
