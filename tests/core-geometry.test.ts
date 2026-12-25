import assert from 'node:assert/strict'
import test from 'node:test'
import {
  angleBetween,
  constrainToCircle,
  createDragSession,
  pointAtAngle,
} from '../packages/core/src/index.ts'

test('clockwise polar coordinates work for displaced rings and circular limits', () => {
  const center = { x: 4, y: 5 }
  assert.equal(angleBetween(center, { x: 4, y: 2 }), -90)
  const p = pointAtAngle(center, 3, 90)
  assert.ok(Math.abs(p.x - 4) < 1e-10 && p.y === 8)
  const ring = constrainToCircle(center, 10)
  assert.deepEqual(ring({ x: 7, y: 9 }), { x: 10, y: 13 })
  const s = createDragSession({
    position: center,
    constrain: constrainToCircle(center, 10, 'disk'),
  })
  s.moveTo({ x: 5, y: 8 })
  assert.deepEqual(s.position, { x: 5, y: 8 })
  s.moveTo({ x: 4, y: 105 })
  assert.deepEqual(s.position, { x: 4, y: 15 })
  assert.throws(() => constrainToCircle(center, -1), RangeError)
})

import { constrainToPath } from '../packages/core/src/index.ts'

test('polyline projection skips degenerate segments, optionally closes the route, and handles endpoints', () => {
  const path = [
    { x: 0, y: 0 },
    { x: 0, y: 0 },
    { x: 0, y: 10 },
    { x: 10, y: 10 },
  ]
  const open = constrainToPath(path)
  assert.deepEqual(open({ x: 2, y: 5 }), { x: 0, y: 5 })
  assert.deepEqual(open({ x: 12, y: 12 }), { x: 10, y: 10 })
  assert.deepEqual(constrainToPath(path, true)({ x: 5, y: 5 }), { x: 5, y: 5 })
  assert.deepEqual(constrainToPath([{ x: 2, y: 3 }])({ x: 15, y: 14 }), { x: 2, y: 3 })
  assert.throws(() => constrainToPath([]), RangeError)
})
