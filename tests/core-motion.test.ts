import assert from 'node:assert/strict'
import test from 'node:test'
import { createDragSession, type DragOptions } from '../packages/core/src/index.ts'

function fling(options: DragOptions, x = 100) {
  const s = createDragSession(options)
  s.down({ x: 0, y: 0, time: 0 })
  s.up({ x, y: 0, time: 100 })
  return s
}

test('host-driven inertia integrates linear braking equally at 60 and 120 Hz, settles once', () => {
  for (const hz of [60, 120]) {
    const events: string[] = []
    const s = fling({
      inertia: { friction: 0, deceleration: 1000, minSpeed: 1, maxSpeed: 500 },
      onRelease: (e) => events.push(e.type),
      onInertiaStart: (e) => events.push(e.type),
      onSettled: (e) => events.push(e.type),
    })
    assert.equal(s.animating, true)
    assert.equal(s.phase, 'inertia')
    for (let frame = 1; frame < hz; frame++) s.tick(100 + (1000 * frame) / hz)
    assert.equal(s.animating, false)
    assert.ok(Math.abs(s.position.x - 225) < 0.01)
    assert.deepEqual(events, ['release', 'inertiaStart', 'settled'])
  }
})
test('interruption, animation lock, pause and programmatic moves prevent stale frames', () => {
  const events: string[] = []
  const s = fling({
    inertia: true,
    onCancel: (e) => events.push(e.reason ?? ''),
    onSettled: () => events.push('settled'),
  })
  s.tick(130)
  const visible = s.position
  s.pause()
  assert.ok(!s.tick(1000))
  s.resume()
  s.tick(2000)
  assert.deepEqual(s.position, visible)
  s.updateOptions({ interruptible: false })
  assert.ok(!s.down({ x: 8, y: 1, time: 2001 }))
  s.updateOptions({ interruptible: true })
  assert.ok(s.down({ x: 8, y: 1, time: 2002 }))
  s.tick(2003)
  assert.deepEqual(s.position, visible)
  s.up({ x: 18, y: 1, time: 2020 })
  assert.equal(s.position.x, visible.x + 10)
  s.moveBy({ x: 5, y: -1 })
  assert.equal(s.tick(2080), false)
  assert.equal(s.position.x, visible.x + 15)
  assert.deepEqual(events, ['interrupted', 'programmatic'])
})
test('elasticity applies to the total excess and springs back to the edge independently of inertia', () => {
  const sequence: string[] = []
  const s = createDragSession({
    bounds: { left: 0, right: 50, top: 0, bottom: 10 },
    bounce: { elasticity: 0.25, stiffness: 200, damping: 30 },
    onRelease: (e) => sequence.push(e.type),
    onBounceStart: (e) => sequence.push(e.type),
    onSettled: (e) => sequence.push(e.type),
  })
  s.down({ x: 0, y: 0, time: 0 })
  s.move({ x: 60, y: 0, time: 60 })
  s.up({ x: 90, y: 0, time: 90 })
  assert.equal(s.position.x, 60)
  assert.equal(s.phase, 'bounce')
  s.tick(190)
  assert.ok(s.position.x > 50 && s.position.x < 60)
  s.tick(4090)
  assert.equal(s.position.x, 50)
  assert.deepEqual(sequence, ['release', 'bounceStart', 'settled'])
})
test('grid or nearest-point snap follows inertia, honors threshold, target changes and reduced motion', () => {
  const s = fling({ snap: 20 }, 73)
  assert.equal(s.phase, 'snap')
  s.tick(150)
  assert.ok(s.position.x > 73 && s.position.x < 80)
  s.updateOptions({
    snap: {
      points: [
        { x: 60, y: 0 },
        { x: 65, y: 0 },
      ],
    },
  })
  s.tick(4000)
  assert.deepEqual(s.position, { x: 65, y: 0 })
  assert.equal(fling({ snap: { threshold: 5, grid: 20 } }, 73).phase, 'idle')
  assert.equal(
    fling({ snap: { target: () => ({ x: 22, y: 0 }) }, reducedMotion: true }, 73).position.x,
    22,
  )
  const stages: string[] = []
  const t = fling({
    inertia: { maxDuration: 30 },
    snap: 100,
    onInertiaStart: (e) => stages.push(e.type),
    onSnapStart: (e) => stages.push(e.type),
    onSettled: (e) => stages.push(e.type),
  })
  t.tick(200)
  t.tick(5000)
  assert.deepEqual(stages, ['inertiaStart', 'snapStart', 'settled'])
  assert.equal(t.position.x, 100)
})
test('inertia brakes at a hard boundary, rebounds with restitution or delegates to custom physics', () => {
  const bounds = { left: 0, right: 120, top: 0, bottom: 20 }
  const s = fling({ bounds, inertia: true })
  s.tick(140)
  assert.equal(s.phase, 'idle')
  assert.equal(s.position.x, 120)
  const b = fling({ bounds, inertia: { friction: 0 }, bounce: { restitution: 0.5 } })
  b.tick(140)
  assert.ok(Math.abs(b.position.x - 110) < 0.001)
  b.tick(160)
  assert.ok(Math.abs(b.position.x - 100) < 0.001)
  const custom = fling({
    inertia: {
      step: ({ position }) => ({
        position: { x: position.x + 10, y: 5 },
        velocity: { x: 0, y: 0 },
      }),
    },
  })
  custom.tick(160)
  assert.deepEqual(custom.position, { x: 110, y: 5 })
  assert.equal(custom.animating, false)
})
test('invalid samples and broken custom algorithms cannot leak nonfinite values to a renderer', () => {
  const s = createDragSession({
    velocity: () => ({ x: NaN, y: 0 }),
    constrain: () => ({ x: Infinity, y: 0 }),
  })
  assert.equal(s.down({ x: 0, y: NaN, time: 0 }), false)
  s.down({ x: 0, y: 0, time: 10 })
  assert.equal(s.move({ x: Infinity, y: 0, time: 11 }), false)
  s.move({ x: 10, y: 0, time: 20 })
  assert.equal(s.position.x, 0)
  const b = fling({
    inertia: { step: () => ({ position: { x: NaN, y: 0 }, velocity: { x: 0, y: 0 } }) },
  })
  assert.equal(b.tick(300), false)
  assert.equal(b.position.x, 100)
  assert.throws(() => createDragSession({ inertia: { mass: 0 } }), RangeError)
  assert.throws(() => s.updateOptions({ resistance: -1 }), RangeError)
  assert.throws(
    () => s.updateOptions({ bounds: { left: 10, right: 2, top: 0, bottom: 1 } }),
    RangeError,
  )
})

import { motionPresets } from '../packages/core/src/index.ts'

test('preset trajectories provide distinct outcomes and finish without a host timeout at 60 and 120 Hz', () => {
  for (const hz of [60, 120]) {
    const precise = fling(motionPresets.precise)
    assert.equal(precise.position.x, 50)
    assert.equal(precise.phase, 'idle')
    const glide = fling(motionPresets.glide)
    const elastic = fling({
      ...motionPresets.elastic,
      bounds: { left: 0, right: 70, top: 0, bottom: 20 },
    })
    assert.equal(elastic.phase, 'bounce')
    for (let frame = 1; frame <= hz * 3; frame++) {
      glide.tick(100 + (frame * 1000) / hz)
      elastic.tick(100 + (frame * 1000) / hz)
    }
    assert.ok(glide.position.x > 250 && glide.position.x < 270)
    assert.equal(elastic.position.x, 70)
    assert.equal(elastic.phase, 'idle')
    assert.equal(glide.phase, 'idle')
  }
})
test('reducing motion and disabling inertia mid-flight stop the old frame and apply current constraints', () => {
  const s = fling({ snap: 20 }, 73)
  s.tick(125)
  s.updateOptions({ reducedMotion: true })
  assert.equal(s.position.x, 80)
  assert.equal(s.animating, false)
  const t = fling({ inertia: true })
  t.tick(150)
  t.updateOptions({ inertia: false })
  assert.equal(t.phase, 'idle')
  const v = fling({ inertia: true, bounds: { left: 0, right: 200, top: 0, bottom: 50 } })
  v.updateOptions({ bounds: { left: 0, right: 500, top: 0, bottom: 50 } })
  assert.equal(v.phase, 'inertia')
  assert.ok(v.tick(160))
  assert.ok(v.position.x > 100)
})
test('release listeners can terminate a session without scheduling stale motion or a second completion', () => {
  for (const mode of ['cancel', 'disable', 'destroy'] as const) {
    const events: string[] = []
    const s = createDragSession({
      inertia: true,
      onRelease: () => s[mode](),
      onCancel: (e) => events.push(e.type),
      onSettled: (e) => events.push(e.type),
    })
    s.down({ x: 0, y: 0, time: 0 })
    assert.equal(s.up({ x: 50, y: 0, time: 40 }), true)
    assert.deepEqual(events, ['cancel'])
    assert.equal(s.tick(80), false)
    assert.equal(s.position.x, 0)
  }
})
test('axis-aligned snapping keeps the untouched coordinate, including after inertia', () => {
  for (const axis of ['x', 'lock', 'dynamic'] as const) {
    const s = fling({ position: { x: 0, y: 7 }, axis, snap: 20 }, 73)
    s.tick(4010)
    assert.deepEqual(s.position, { x: 80, y: 7 })
  }
})
test('layout refresh and a new press during elastic recovery preserve the visible offset', () => {
  const bounds = { left: 0, top: 0, right: 50, bottom: 10 }
  const s = fling({ bounds, bounce: { elasticity: 0.5 } })
  s.tick(125)
  const visible = s.position.x
  assert.ok(visible > 50)
  s.updateOptions({ bounds: { ...bounds } })
  assert.equal(s.position.x, visible)
  assert.equal(s.phase, 'bounce')
  s.down({ x: 0, y: 0, time: 130 })
  s.move({ x: 4, y: 0, time: 140 })
  assert.ok(Math.abs(s.position.x - (visible + 2)) < 1e-8)
})

test('a tap during elastic recovery returns inside bounds without completing the interrupted drag', () => {
  const events: string[] = []
  const s = fling({
    bounds: { left: 0, top: 0, right: 50, bottom: 10 },
    bounce: { elasticity: 0.5 },
    onCancel: (e) => events.push(e.reason ?? ''),
    onTap: (e) => events.push(e.type),
    onRelease: (e) => events.push(e.type),
    onSettled: (e) => events.push(e.type),
  })
  s.tick(125)
  const visible = s.position.x
  assert.ok(visible > 50)
  s.down({ x: 0, y: 0, time: 130 })
  assert.equal(s.position.x, visible)
  s.up({ x: 0, y: 0, time: 131 })
  assert.equal(s.tick(5000), false)
  assert.equal(s.position.x, 50)
  assert.deepEqual(events, ['release', 'interrupted', 'tap'])
})
