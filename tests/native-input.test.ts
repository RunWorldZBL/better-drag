import assert from 'node:assert/strict'
import test from 'node:test'
import { createNativeDrag, type NativeSample } from '../packages/react-native/src/input.ts'

function touch(identifier: number, pageX = 0, pageY = 0): NativeSample {
  return { identifier, pageX, pageY }
}

test('native responder tracks one identifier with logical page coordinates and ignores duplicate grant', () => {
  const events: string[] = []
  const drag = createNativeDrag({
    position: { x: 12, y: 15 },
    onDragStart: (e) => events.push(e.type),
    onSettled: (e) => events.push(e.type),
  })
  drag.start([touch(2, 45, 40)], 0)
  drag.start([touch(2, 45, 40), touch(5)], 1)
  drag.move([touch(2, 48, 40), touch(5, 30)], 2)
  assert.equal(drag.session.active, false)
  drag.end([touch(5, 60)], 3)
  drag.end([touch(2, 55, 45)], 4)
  assert.deepEqual(drag.session.position, { x: 22, y: 20 })
  assert.deepEqual(events, ['dragStart', 'settled'])
})
test('a second contact can cancel a drag, and termination never synthesizes a release', () => {
  const reasons: string[] = []
  const drag = createNativeDrag({
    secondPointer: 'cancel',
    onCancel: (e) => reasons.push(e.reason ?? ''),
    onRelease: () => assert.fail('unexpected release'),
  })
  drag.start([touch(5)], 10)
  drag.move([touch(5, 30)], 20)
  drag.start([touch(6)], 25)
  assert.equal(drag.session.position.x, 0)
  drag.end([touch(5), touch(6)], 30)
  drag.updateOptions({ sensitivity: 0.5 })
  drag.start([touch(8)], 40)
  drag.move([touch(8, 60)], 50)
  assert.equal(drag.session.position.x, 30)
  drag.cancel('background')
  drag.end([touch(8)], 60)
  drag.destroy()
  drag.start([touch(8)], 70)
  assert.deepEqual(reasons, ['second-pointer', 'background'])
  assert.equal(drag.session.phase, 'destroyed')
})
test('transform mode tracks the centroid and preserves single-finger continuity across contact changes', () => {
  const values: number[][] = []
  const phases: string[] = []
  const drag = createNativeDrag({
    secondPointer: 'transform',
    onTransform: (e) => {
      values.push([e.scale, e.rotation])
      phases.push(e.phase)
    },
  })
  drag.start([touch(1)], 0)
  drag.move([touch(1, 20)], 10)
  assert.equal(phases.length, 0)
  drag.start([touch(2, 30)], 20)
  assert.deepEqual(phases, ['start'])
  drag.move([touch(2, 20, 20)], 30)
  assert.deepEqual(drag.session.position, { x: 15, y: 10 })
  assert.ok(values.some(([scale, rotation]) => scale === 2 && rotation === 90))
  drag.end([touch(1, 20)], 40)
  drag.move([touch(2, 23, 21)], 50)
  assert.deepEqual(drag.session.position, { x: 18, y: 11 })
  drag.end([touch(2, 23, 21)], 60)
  assert.deepEqual(phases, ['start', 'update', 'update', 'update', 'end'])
  assert.equal(drag.session.phase, 'idle')
})

test('accessibility actions respect axis, constraints, lifecycle and pause', () => {
  const outcomes: boolean[] = []
  const drag = createNativeDrag({
    axis: 'y',
    accessibilityStep: 8,
    bounds: { left: 0, right: 1, top: -2, bottom: 10 },
    onSettled: (e) => outcomes.push(e.commit),
  })
  assert.equal(drag.accessibility('increment', 10), true)
  assert.equal(drag.session.position.y, 8)
  drag.accessibility('decrement', 20)
  assert.equal(drag.session.position.y, 0)
  drag.session.pause()
  assert.equal(drag.accessibility('increment', 30), false)
  assert.deepEqual(outcomes, [true, true])
})
test('native controller accepts runtime disable/enable even without a React wrapper', () => {
  const drag = createNativeDrag({ disabled: true })
  drag.start([touch(1)], 0)
  assert.equal(drag.session.phase, 'disabled')
  drag.updateOptions({ disabled: false })
  drag.start([touch(2)], 5)
  drag.move([touch(2, 20)], 10)
  drag.updateOptions({ disabled: true })
  assert.equal(drag.session.phase, 'disabled')
  assert.equal(drag.session.position.x, 0)
})

test('native pressure preserves force samples, distinguishing zero from absent force', () => {
  const samples: (number | undefined)[] = []
  const drag = createNativeDrag({
    onDown: (e) => samples.push(e.input.pressure),
    onDragMove: (e) => samples.push(e.input.pressure),
    onRelease: (e) => samples.push(e.input.pressure),
  })
  drag.start([{ ...touch(1), force: 0.25 }], 0)
  drag.move([{ ...touch(1, 8), force: 0.75 }], 10)
  drag.move([{ ...touch(1, 10), force: 0 }], 20)
  drag.end([touch(1, 10)], 30)
  assert.deepEqual(samples, [0.25, 0.75, 0, undefined])
  drag.destroy()
})
