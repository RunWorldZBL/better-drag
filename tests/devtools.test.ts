import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createDragSession } from '../packages/core/src/index.ts'
import { createDevTools, replay } from '../packages/devtools/src/index.ts'

test('a local recording replays deterministically with the same options, including commands and cancellation', () => {
  const session = createDragSession({ axis: 'x', position: { x: 10, y: 0 } })
  const tools = createDevTools({ now: () => 80 })
  const detach = tools.attach(session, 'track')
  session.moveBy({ x: 2, y: 0 })
  tools.record()
  session.down({ x: 35, y: 8, time: 10, id: 7 })
  session.move({ x: 86, y: 44, time: 55, id: 7 })
  session.cancel('escape')
  session.updateOptions({ axis: 'free' })
  session.down({ x: 20, y: 20, time: 64 })
  session.up({ x: 90, y: 22, time: 75 })
  const trace = tools.stop()
  const result = replay(JSON.parse(JSON.stringify(trace)), { axis: 'x' })
  assert.deepEqual(result.position, { x: 82, y: 2 })
  assert.deepEqual(result.position, session.position)
  assert.deepEqual(
    result.events.filter((e) => e.type === 'cancel').map((e) => [e.reason, e.position]),
    [['escape', { x: 12, y: 0 }]],
  )
  assert.deepEqual(
    result.events.filter((e) => e.type === 'dragMove').map((e) => e.direction),
    ['right', 'right'],
  )
  assert.equal(trace.actions.length, 6)
  assert.equal(trace.actions[0]?.name, 'track')
  assert.equal(tools.snapshot().events.find((e) => e.event.type === 'dragMove')?.latency, 25)
  detach()
  const total = tools.snapshot().events.length
  session.moveTo({ x: 5, y: 0 })
  assert.equal(tools.snapshot().events.length, total)
})

test('a shared contact reports the responders, timing and bounded traces, and disappears after teardown', () => {
  const a = createDragSession()
  const b = createDragSession()
  const inspector = createDevTools({ limit: 3 })
  inspector.attach(a, 'top')
  inspector.attach(b, 'bottom')
  inspector.record()
  for (const session of [a, b]) session.down({ x: 0, y: 0, time: 50, id: 1, pointerType: 'pen' })
  for (const ms of [40, 60, 80, 100, 120, 140]) inspector.frame(ms)
  for (const session of [a, b]) session.move({ x: 30, y: 20, time: 155, id: 1, pointerType: 'pen' })
  const view = inspector.snapshot()
  assert.equal(view.fps, 50)
  assert.equal(view.events.length, 3)
  assert.equal(view.conflicts.length, 1)
  assert.deepEqual(view.conflicts[0]?.names, ['top', 'bottom'])
  assert.equal(view.conflicts[0]?.id, 1)
  const trace = inspector.stop()
  assert.equal(trace.actions.length, 3)
  assert.equal(trace.truncated, true)
  assert.throws(() => inspector.record(), /before pressing/)
  inspector.destroy()
  b.cancel()
  assert.equal(inspector.snapshot().events.length, 0)
})

test('JSON export distinguishes the visible starting point from the reset origin', () => {
  const session = createDragSession({ position: { x: 2, y: 5 } })
  const inspector = createDevTools()
  inspector.attach(session, 'track')
  session.moveTo({ x: 12, y: 10 })
  inspector.record()
  session.moveBy({ x: 25, y: 6 })
  session.reset()
  const trace = JSON.parse(JSON.stringify(inspector.stop()))
  const result = replay(trace)
  assert.deepEqual(result.position, session.position)
  assert.deepEqual(
    result.events.map((e) => e.position),
    [
      { x: 37, y: 16 },
      { x: 2, y: 5 },
    ],
  )
  const original = replay({
    version: 1,
    initial: trace.initial,
    actions: trace.actions,
    truncated: false,
  })
  assert.deepEqual(original.position, { x: 12, y: 10 })
})

test('clearing a constraint survives a JSON round trip while functions remain private', () => {
  const options = { bounds: { left: 0, right: 5, top: 0, bottom: 5 } }
  const session = createDragSession(options)
  const inspector = createDevTools()
  inspector.attach(session)
  inspector.record()
  session.updateOptions({
    bounds: undefined,
    onChange: () => {
      throw new Error('not serialized')
    },
  })
  const trace = inspector.stop()
  inspector.clear()
  const exported = JSON.stringify(trace)
  assert.ok(!exported.includes('not serialized'))
  const parsed = JSON.parse(exported)
  parsed.actions.push({ name: 'drag', action: { type: 'moveBy', point: { x: 10, y: 10 } } })
  assert.deepEqual(replay(parsed, options).position, { x: 10, y: 10 })
})

test('recording rejects a drag already in progress and can attach it once idle', () => {
  const tools = createDevTools()
  const tile = createDragSession()
  tools.record()
  tile.down({ x: 0, y: 0, time: 0 })
  tile.move({ x: 10, y: 0, time: 10 })
  assert.throws(() => tools.attach(tile, 'tile'), /before pressing/)
  tile.up({ x: 30, y: 0, time: 30 })
  tools.attach(tile, 'tile')
  tile.moveBy({ x: 5, y: 0 })
  const trace = tools.stop()
  assert.deepEqual(trace.initial.tile, { x: 30, y: 0 })
  assert.deepEqual(replay(trace).position, { x: 35, y: 0 })
})

test('detaching reserves the recorded name until stop without blocking independent targets', () => {
  const tools = createDevTools()
  const first = createDragSession()
  const next = createDragSession({ position: { x: 30, y: 0 } })
  const detach = tools.attach(first, 'left')
  tools.record()
  first.moveBy({ x: 10, y: 0 })
  detach()
  assert.throws(() => tools.attach(next, 'left'), /unique target name/)
  const detachNext = tools.attach(next, 'right')
  next.moveBy({ x: 20, y: 0 })
  const trace = JSON.parse(JSON.stringify(tools.stop()))
  assert.deepEqual(replay(trace, {}, 'left').position, { x: 10, y: 0 })
  assert.deepEqual(replay(trace, {}, 'right').position, { x: 50, y: 0 })
  detachNext()
  tools.attach(next, 'left')
  tools.record()
  assert.deepEqual(tools.stop().initial.left, { x: 50, y: 0 })
})

test('release is not a safe recording boundary before motion has been selected', () => {
  const session = createDragSession({ snap: 50 })
  const attached = createDevTools()
  const late = createDevTools()
  attached.attach(session)
  late.record()
  session.on('release', (event) => {
    assert.equal(event.phase, 'idle')
    assert.throws(() => attached.record(), /before pressing/)
    assert.throws(() => late.attach(session), /before pressing/)
  })
  session.down({ x: 0, y: 0, time: 0 })
  session.move({ x: 32, y: 0, time: 10 })
  session.up({ x: 32, y: 0, time: 20 })
  session.tick(4000)
  assert.equal(session.position.x, 50)
  attached.record()
  late.attach(session)
  assert.deepEqual(replay(late.stop(), { snap: 50 }).position, session.position)
})

test('stop or detach during unfinished input marks only the affected recording as incomplete', () => {
  for (const action of ['stop', 'detach', 'pause', 'release', 'animation', 'cancel', 'destroy']) {
    const inspector = createDevTools()
    const session = createDragSession({ snap: 50 })
    const remove = inspector.attach(session)
    inspector.record()
    session.down({ x: 0, y: 0, time: 0 })
    session.move({ x: 32, y: 0, time: 10 })
    if (action === 'detach') remove()
    if (action === 'pause') session.pause()
    if (action === 'release') session.on('release', remove)
    if (action === 'release' || action === 'animation') session.up({ x: 32, y: 0, time: 20 })
    if (action === 'cancel') session.cancel()
    if (action === 'destroy') session.destroy()
    const trace = inspector.stop()
    assert.equal(trace.truncated, !['cancel', 'destroy'].includes(action), action)
    remove()
    inspector.record()
    assert.equal(inspector.stop().truncated, false)
  }
})

test('a stale detach does not clear a later binding of the same session and name', () => {
  const tools = createDevTools()
  const session = createDragSession()
  const first = tools.attach(session, 'tile')
  tools.record()
  first()
  tools.stop()
  const second = tools.attach(session, 'tile')
  first()
  tools.record()
  session.moveBy({ x: 15, y: 0 })
  const trace = tools.stop()
  assert.deepEqual(trace.initial.tile, { x: 0, y: 0 })
  assert.deepEqual(replay(trace).position, { x: 15, y: 0 })
  second()
  tools.record()
  session.moveBy({ x: 8, y: 0 })
  assert.deepEqual(tools.stop().actions, [])
})

test('an interrupting command is not an idle boundary for a new recording', () => {
  for (const action of ['down', 'moveTo', 'reset']) {
    const session = createDragSession({ snap: 50 })
    const late = createDevTools()
    late.record()
    const bound = createDevTools()
    bound.attach(session)
    bound.record()
    let cancelled = false
    session.on('cancel', () => {
      cancelled = true
      assert.throws(() => late.attach(session), /before pressing/)
      assert.throws(() => bound.record(), /before pressing/)
      assert.equal(bound.stop().truncated, true)
    })
    session.down({ x: 0, y: 0, time: 0 })
    session.up({ x: 32, y: 0, time: 10 })
    if (action === 'down') {
      session.down({ x: 32, y: 0, time: 15 })
      session.up({ x: 100, y: 0, time: 30 })
      session.tick(4000)
    } else if (action === 'reset') session.reset()
    else session.moveTo({ x: 100, y: 0 })
    assert.equal(cancelled, true, action)
    late.attach(session)
    assert.deepEqual(replay(late.stop(), { snap: 50 }).position, session.position)
  }
})
