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
