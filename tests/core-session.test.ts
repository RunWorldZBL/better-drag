import assert from 'node:assert/strict'
import test from 'node:test'
import { createDragSession, type DragEvent, type DragInput } from '../packages/core/src/index.ts'

function at(x: number, y = 0, time = 0): DragInput {
  return { x, y, time }
}
test('free drag keeps the grab offset, releases and settles exactly once', () => {
  const events: DragEvent[] = []
  const session = createDragSession({ position: { x: 1, y: 2 } })
  session.on('*', (e) => events.push(e))
  assert.equal(session.down(at(110, 102)), true)
  assert.equal(session.phase, 'pending')
  assert.equal(session.move(at(106, 104, 10)), true)
  assert.equal(session.active, true)
  assert.deepEqual(session.position, { x: -3, y: 4 })
  assert.equal(session.up(at(111, 125, 20)), true)
  assert.equal(session.up(at(111, 125, 21)), false)
  assert.equal(session.phase, 'idle')
  assert.deepEqual(session.position, { x: 2, y: 25 })
  assert.deepEqual(
    events.map((e) => e.type),
    ['down', 'dragStart', 'dragMove', 'change', 'dragMove', 'change', 'release', 'settled'],
  )
  assert.equal(events.at(-1)?.changed, true)
})
test('pending contacts stay clickable below device thresholds, activation latches even at the origin', () => {
  for (const [pointerType, threshold] of [
    ['mouse', 3],
    ['touch', 6],
    ['pen', 2],
    ['keyboard', 0],
  ] as const) {
    const events: DragEvent[] = []
    const session = createDragSession()
    session.on('*', (e) => events.push(e))
    session.down({ ...at(0), pointerType, id: 8 })
    assert.equal(session.down(at(20)), false)
    assert.equal(session.move(at(100)), false)
    assert.equal(session.move({ ...at(Math.max(threshold - 1, 0)), id: 8 }), false)
    assert.equal(session.up({ ...at(0), id: 8 }), false)
    assert.deepEqual(
      events.map((e) => e.type),
      ['down', 'tap'],
    )
    session.down({ ...at(0), pointerType })
    session.move(at(Math.max(threshold - 1, 0)))
    assert.ok(session.move(at(threshold || 1)))
    assert.equal(session.position.x, threshold || 1)
    assert.ok(session.up(at(0)))
    assert.equal(events.at(-1)?.type, 'settled')
    assert.equal(events.at(-1)?.commit, false)
    assert.equal(events.filter((e) => e.type === 'tap').length, 1)
  }
})
test('cancellation is exclusive with settlement and reports the configured disposition', () => {
  for (const cancelBehavior of [undefined, 'keep', 'commit'] as const) {
    const events: DragEvent[] = []
    const s = createDragSession(cancelBehavior ? { cancelBehavior } : {})
    s.on('*', (e) => events.push(e))
    s.down(at(123))
    s.move(at(128))
    assert.ok(s.cancel('escape'))
    assert.equal(s.cancel(), false)
    assert.equal(s.up(at(129)), false)
    assert.equal(s.position.x, cancelBehavior ? 5 : 0)
    const e = events.at(-1)
    assert.equal(e?.type, 'cancel')
    assert.equal(e?.reason, 'escape')
    assert.equal(e?.initial.x, 0)
    assert.equal(e?.commit, cancelBehavior === 'commit')
    assert.ok(!events.some((e) => ['release', 'settled', 'tap'].includes(e.type)))
  }
})
test('reentrant disable, unsubscribe, and destroy supersede the current input', () => {
  const seen: string[] = []
  const s = createDragSession({
    onDragStart() {
      s.disable()
    },
  })
  const off = s.on('*', (e) => seen.push(e.type))
  s.down(at(0))
  assert.equal(s.move(at(40)), false)
  assert.deepEqual(seen, ['down', 'cancel'])
  assert.equal(s.phase, 'disabled')
  assert.equal(s.down(at(0)), false)
  s.enable()
  off()
  s.down(at(0))
  s.destroy()
  s.enable()
  assert.equal(s.down(at(0)), false)
  assert.equal(s.phase, 'destroyed')
  assert.deepEqual(seen, ['down', 'cancel'])
})
test('pausing freezes drag and rebases input; an up during pause cannot strand the session', () => {
  const s = createDragSession()
  s.down(at(10))
  s.move(at(20))
  s.pause()
  assert.equal(s.phase, 'paused')
  assert.equal(s.move(at(80)), false)
  assert.equal(s.position.x, 10)
  s.resume()
  s.move(at(82))
  assert.equal(s.position.x, 12)
  s.rebase({ ...at(300), id: 4 })
  assert.equal(s.move(at(301)), false)
  s.move({ ...at(302), id: 4 })
  assert.equal(s.position.x, 14)
  s.pause()
  s.up({ ...at(302), id: 4 })
  s.resume()
  assert.equal(s.phase, 'idle')
  assert.equal(s.position.x, 0)
})
test('programmatic changes keep the drag baseline; reset cancels and restores the original position', () => {
  const s = createDragSession({ position: at(10) })
  s.moveBy(at(2))
  assert.equal(s.position.x, 12)
  s.down(at(100))
  s.moveTo(at(-5))
  s.move(at(110))
  assert.equal(s.position.x, 5)
  s.updateOptions({ position: at(77) })
  s.move(at(111))
  assert.equal(s.position.x, 78)
  s.reset()
  assert.equal(s.phase, 'idle')
  assert.deepEqual(s.position, { x: 10, y: 0 })
  s.destroy()
  s.moveBy(at(5))
  assert.equal(s.position.x, 10)
})
test('continuous handoff reports only excess input and its velocity per sample, and reverses immediately', () => {
  const events: DragEvent[] = []
  const s = createDragSession({
    sensitivity: 2,
    bounds: { left: 0, right: 14, top: 0, bottom: 20 },
    onDragMove: (e) => events.push(e),
  })
  s.down(at(0))
  s.move(at(10, 5, 10))
  s.move(at(12, 5, 20))
  s.move(at(10, 6, 30))
  assert.deepEqual(
    events.map((e) => e.remaining),
    [
      { x: 3, y: 0 },
      { x: 2, y: 0 },
      { x: 0, y: 0 },
    ],
  )
  assert.deepEqual(
    events.map((e) => e.remainingVelocity.x),
    [300, 200, 0],
  )
  assert.deepEqual(s.position, { x: 10, y: 12 })
  s.updateOptions({
    bounds: { left: 5, right: 8, top: 3, bottom: 15 },
    sensitivity: 1,
    resistance: 1,
  })
  assert.equal(s.position.x, 8)
  s.move(at(8, 6, 40))
  assert.equal(s.position.x, 7)
})
test('axis modes support fixed, initial lock, hysteresis when switching and per-session dead zones', () => {
  const s = createDragSession({ axis: 'lock', threshold: 0, deadZone: 2 })
  s.down(at(0))
  assert.equal(s.move(at(1)), false)
  s.move(at(5, 1))
  s.move(at(7, 25))
  assert.deepEqual(s.position, { x: 7, y: 0 })
  s.updateOptions({ axis: 'dynamic', switchThreshold: 5 })
  s.move(at(12, 26))
  s.move(at(12, 29))
  assert.deepEqual(s.position, { x: 12, y: 0 })
  s.move(at(12, 32))
  assert.deepEqual(s.position, { x: 12, y: 3 })
  s.updateOptions({ axis: 'x' })
  s.move(at(14, 40))
  assert.deepEqual(s.position, { x: 14, y: 3 })
  s.updateOptions({ axis: 'y' })
  s.move(at(18, 44))
  assert.deepEqual(s.position, { x: 14, y: 7 })
  s.updateOptions({ axis: 45 })
  s.move(at(28, 44))
  assert.ok(Math.abs(s.position.x - 19) < 1e-8 && Math.abs(s.position.y - 12) < 1e-8)
})
test('release velocity uses recent consumed motion, expires while held and can be replaced', () => {
  const speeds: number[] = []
  const s = createDragSession({ onRelease: (e) => speeds.push(e.speed) })
  s.down(at(0))
  s.move(at(20, 0, 10))
  s.up(at(20, 0, 20))
  s.down(at(0))
  s.move(at(20, 0, 10))
  s.up(at(20, 0, 120))
  s.updateOptions({ velocity: (samples) => ({ x: 3, y: samples.length + 2 }) })
  s.down(at(0))
  s.up(at(20, 0, 10))
  assert.deepEqual(speeds, [1000, 0, 5])
})
test('observer records unclaimed samples, pause, changes and cleanup without duplicate internal commands', () => {
  const seen: string[] = []
  const s = createDragSession()
  const off = s.observe((a) => seen.push(a.type))
  s.down(at(2))
  s.move(at(3))
  s.up(at(3))
  s.pause()
  s.resume()
  s.moveBy(at(3))
  s.updateOptions({ position: at(10) })
  s.destroy()
  s.enable()
  off()
  assert.deepEqual(seen, [
    'down',
    'move',
    'up',
    'pause',
    'resume',
    'moveBy',
    'updateOptions',
    'destroy',
  ])
})
test('explicit cancellation commits only when chosen, never on reset or animation takeover', () => {
  const commits: boolean[] = []
  const s = createDragSession({
    cancelBehavior: 'commit',
    inertia: true,
    onCancel: (e) => commits.push(e.commit),
  })
  s.down(at(0))
  s.move(at(10))
  s.reset()
  s.down(at(0))
  s.up(at(15, 0, 10))
  s.tick(20)
  s.down(at(0, 0, 21))
  s.move(at(8, 0, 25))
  s.cancel('done')
  assert.deepEqual(commits, [false, false, true])
})

test('resuming a locked drag keeps its first axis until the next press', () => {
  const s = createDragSession({ axis: 'lock' })
  s.down(at(0))
  s.move(at(10))
  s.pause()
  s.move(at(15))
  s.resume()
  s.move(at(15, 20))
  assert.deepEqual(s.position, { x: 10, y: 0 })
  s.up(at(15, 20))
  s.down(at(15, 20))
  s.up(at(15, 40))
  assert.deepEqual(s.position, { x: 10, y: 20 })
})
