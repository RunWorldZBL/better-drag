import assert from 'node:assert/strict'
import test from 'node:test'
import * as dnd from '../packages/dnd/src/model.ts'

test('move across a gap uses original indices, orders selected rows and preserves the input', () => {
  const rows = ['A', 'B', 'C', 'D', 'E']
  const result = dnd.transfer(rows, [3, 1], rows, 5)
  assert.deepEqual(result.source, ['A', 'C', 'E', 'B', 'D'])
  assert.equal(result.source, result.target)
  assert.deepEqual(rows, ['A', 'B', 'C', 'D', 'E'])
  assert.deepEqual(
    dnd.transfer(rows, [3, 1], ['x'], 0, (s) => s + s),
    { source: rows, target: ['BB', 'DD', 'x'] },
  )
  assert.throws(() => dnd.transfer(rows, [5], [], 0), RangeError)
})

const boxes = [
  { left: 0, top: 0, width: 20, height: 20 },
  { left: 24, top: 0, width: 20, height: 20 },
  { left: 0, top: 25, width: 20, height: 20 },
]
test('grid chooses a row then a side, including the empty trailing cells', () => {
  assert.equal(dnd.insertionIndex({ x: 2, y: 21 }, boxes, 'grid'), 0)
  assert.equal(dnd.insertionIndex({ x: 30, y: 14 }, boxes, 'grid'), 1)
  assert.equal(dnd.insertionIndex({ x: 36, y: 13 }, boxes, 'grid'), 2)
  assert.equal(dnd.insertionIndex({ x: 40, y: 30 }, boxes, 'grid'), 3)
  assert.equal(dnd.insertionIndex({ x: 1, y: 0 }, []), 0)
  assert.equal(dnd.insertionIndex({ x: 1, y: 30 }, boxes, 'vertical'), 2)
  assert.equal(dnd.insertionIndex({ x: 35, y: 0 }, boxes.slice(0, 2), 'horizontal'), 2)
})

test('tree movement includes descendants, rejects cycles and preserves adjacent subtrees', () => {
  const depths = [0, 1, 2, 1, 0]
  assert.deepEqual(dnd.treeRange(depths, 1), [1, 2])
  assert.equal(dnd.treeDepth(depths, 2, 2, [1, 2]), null)
  assert.equal(dnd.treeDepth(depths, 4, 8, [1, 2]), 2)
  assert.equal(dnd.treeDepth(depths, 1, 0), 1)
  assert.equal(dnd.treeDepth(depths, 5, 2, [4]), 2)
})

test('virtual gaps use absolute scroll offsets with fixed or measured heights', () => {
  assert.equal(dnd.virtualIndex(40016, 5000, 32), 1251)
  assert.equal(dnd.virtualIndex(-130, 50, 20), 0)
  assert.equal(dnd.virtualIndex(150, 3, 20), 3)
  const offsets = [0, 100, 110, 210]
  assert.equal(
    dnd.virtualIndex(106, 3, (i) => offsets[i] ?? 0),
    2,
  )
  assert.throws(() => dnd.virtualIndex(1, 100, 0), RangeError)
})

test('edge velocity is bounded and signed, with a dead zone and no scroll outside', () => {
  const rect = { left: 0, top: 0, width: 60, height: 100 }
  assert.deepEqual(dnd.edgeVelocity({ x: 10, y: 100 }, rect, 20, 100), { x: -50, y: 100 })
  assert.deepEqual(dnd.edgeVelocity({ x: 15, y: 102 }, rect), { x: 0, y: 0 })
  assert.deepEqual(dnd.edgeVelocity({ x: 30, y: 50 }, rect), { x: 0, y: 0 })
})

test('collision excludes missed targets, supports closest-center, overlap and custom priorities', () => {
  const drag = { left: 18, top: 0, width: 20, height: 20 }
  const point = { x: 22, y: 5 }
  assert.equal(dnd.collisionIndex(point, drag, boxes), -1)
  assert.equal(dnd.collisionIndex(point, drag, boxes, 'overlap'), 1)
  assert.equal(dnd.collisionIndex({ x: 100, y: 100 }, drag, boxes, 'closest'), 2)
  assert.equal(
    dnd.collisionIndex(point, drag, boxes, ({ index }) => (index === 1 ? 10 : null)),
    1,
  )
})

test('tree proposals reject malformed levels, including missing parents and non-finite depths', () => {
  assert.equal(dnd.treeDepth([0, 2, 0], 2, 0), null)
  assert.equal(dnd.treeDepth([0, 1.25], 2, 0), null)
  assert.equal(dnd.treeDepth([0, Number.NaN], 2, 0), null)
})

test('virtual lookups reject invalid offsets and terminate near the safe integer limit', () => {
  assert.throws(() => dnd.virtualIndex(100, 8, () => Number.NaN), RangeError)
  assert.throws(() => dnd.virtualIndex(100, 8, (i) => 100 - i), RangeError)
  let calls = 0
  const result = dnd.virtualIndex(Number.MAX_SAFE_INTEGER - 2, Number.MAX_SAFE_INTEGER, (i) => {
    if (++calls > 120) throw new Error('Binary search failed to converge')
    return i
  })
  assert.ok(result >= Number.MAX_SAFE_INTEGER - 2)
})
