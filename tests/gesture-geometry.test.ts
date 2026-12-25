import assert from 'node:assert/strict'
import test from 'node:test'
import {
  alignRect,
  composeTransforms,
  inverseTransform,
  resizeRect,
  resizeSplit,
  rotatePoint,
  transformGroup,
  transformPoint,
} from '../packages/gestures/src/model.ts'

const box = Object.freeze({ x: 20, y: 30, width: 100, height: 50 })
test('resizing anchors opposite edges, projects onto aspect ratio and clamps centered dimensions', () => {
  assert.deepEqual(resizeRect(box, 'nw', { x: -20, y: -10 }, { aspectRatio: true }), {
    x: 0,
    y: 20,
    width: 120,
    height: 60,
  })
  assert.deepEqual(
    resizeRect(box, 'e', { x: 80, y: 100 }, { aspectRatio: 2, fromCenter: true, maxHeight: 70 }),
    { x: 0, y: 20, width: 140, height: 70 },
  )
  assert.deepEqual(resizeRect(box, 's', { x: 100, y: -80 }, { minHeight: 20 }), {
    x: 20,
    y: 30,
    width: 100,
    height: 20,
  })
  assert.deepEqual(resizeRect(box, 'w', { x: 150, y: 0 }), { x: 120, y: 30, width: 0, height: 50 })
  assert.throws(
    () =>
      resizeRect(box, 'se', { x: 10, y: 10 }, { minWidth: 100, maxHeight: 30, aspectRatio: true }),
    RangeError,
  )
})

test('the same transform rotates and scales a group around zero and can be inverted', () => {
  const transform = composeTransforms(
    { x: 10, y: 0, scale: 1, rotation: 0 },
    { x: 0, y: 0, scale: 2, rotation: 90 },
  )
  const [first, second] = transformGroup(
    [
      { id: 'a', x: -5, y: -5, width: 10, height: 10, rotation: 15 },
      { id: 'b', x: 5, y: -5, width: 10, height: 10 },
    ],
    transform,
  )
  assert.equal(first?.id, 'a')
  assert.equal(first?.rotation, 105)
  assert.equal(first?.width, 20)
  assert.equal(first?.y, 10)
  assert.equal(second?.y, 30)
  assert.ok(second && Math.abs(second.x + 10) < 1e-9)
  const point = transformPoint({ x: 0, y: 40 }, inverseTransform(transform))
  assert.ok(Math.abs(point.x - 10) < 1e-9 && Math.abs(point.y) < 1e-9)
  assert.deepEqual(rotatePoint({ x: 10, y: 5 }, 90, { x: 5, y: 5 }), { x: 5, y: 10 })
  assert.throws(() => inverseTransform({ ...transform, scale: 0 }), RangeError)
})

test('guides choose the nearest center, edge or gap on each axis, never forcing out-of-range alignment', () => {
  const moving = { x: 133, y: 46, width: 20, height: 20 }
  assert.deepEqual(alignRect(moving, [box], { gap: 12 }), { ...moving, x: 132, y: 45 })
  assert.deepEqual(alignRect(moving, [box], { gap: 12, threshold: 0 }), moving)
  assert.deepEqual(alignRect(moving, [box, { ...box, x: 134, y: 46 }], { gap: 12 }), {
    ...moving,
    x: 132,
    y: 46,
  })
  assert.throws(() => alignRect(moving, [box], { threshold: -1 }), RangeError)
})

test('moving a divider conserves the pair total under both neighbor limits', () => {
  const sizes = Object.freeze([80, 100, 150])
  assert.deepEqual(
    resizeSplit(sizes, 1, 120, { min: [10, 50, 60], max: [100, 160, 250] }),
    [80, 160, 90],
  )
  assert.deepEqual(resizeSplit(sizes, 0, -200, { min: 30 }), [30, 150, 150])
  assert.throws(() => resizeSplit(sizes, 1, 5, { min: 130 }), RangeError)
  assert.throws(() => resizeSplit(sizes, 2, 5), RangeError)
})
