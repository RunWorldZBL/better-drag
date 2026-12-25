import { isPreorder } from './tree.ts'

function checkIndex(index: number, max: number) {
  if (!Number.isInteger(index) || index < 0 || index > max)
    throw new RangeError('Index outside list')
}

/**
 * Move ordered rows to a gap in the original target, without mutating either input.
 * Pass the same array twice to reorder, or supply a clone function to copy.
 */
export function transfer<T>(
  source: readonly T[],
  indices: readonly number[],
  target: readonly T[],
  index: number,
  clone?: (item: T) => T,
): { source: T[]; target: T[] } {
  checkIndex(index, target.length)
  const selected = new Set(indices)
  for (const row of selected) checkIndex(row, source.length - 1)
  const moving = source.filter((_, i) => selected.has(i))
  const remaining = clone ? [...source] : source.filter((_, i) => !selected.has(i))
  const next = source === target ? remaining : [...target]
  const gap = source === target && !clone ? index - indicesBefore(selected, index) : index
  const output = next
    .slice(0, gap)
    .concat(clone ? moving.map((item) => clone(item)) : moving, next.slice(gap))
  return { source: source === target ? output : remaining, target: output }
}
function indicesBefore(indices: Set<number>, index: number) {
  let before = 0
  for (const row of indices) if (row < index) before++
  return before
}

/** All coordinates and dimensions use the host's logical pixels. */
export interface DragPoint {
  /** Horizontal component. */
  x: number
  /** Vertical component. */
  y: number
}
/** Axis-aligned rectangle in logical pixels. */
export interface DragRect {
  /** Left in logical pixels. */
  left: number
  /** Top in logical pixels. */
  top: number
  /** Width in logical pixels. */
  width: number
  /** Height in logical pixels. */
  height: number
}
/** Reading order for sortable rows. Defaults to vertical. */
export type SortLayout = 'vertical' | 'horizontal' | 'grid' | 'tree'

/** Gap in reading order. Grid rows are in DOM order, wrapping to the next line. */
export function insertionIndex(
  point: DragPoint,
  rects: readonly DragRect[],
  layout: SortLayout = 'vertical',
): number {
  if (layout === 'grid') {
    let row = 0
    let bottom = -Infinity
    let end = rects.length
    for (const [i, rect] of rects.entries()) {
      if (rect.top >= bottom && i > 0) {
        if (point.y < (rect.top + bottom) / 2) {
          end = i
          break
        }
        row = i
      }
      bottom = Math.max(bottom, rect.top + rect.height)
    }
    if (end === rects.length && point.y >= bottom) return end
    for (let i = row; i < end; i++) {
      const rect = rects[i]
      if (rect && point.x < rect.left + rect.width / 2) return i
    }
    return end
  }
  const i = rects.findIndex((r) =>
    layout === 'horizontal' ? point.x < r.left + r.width / 2 : point.y < r.top + r.height / 2,
  )
  return i < 0 ? rects.length : i
}

/** Preorder indices of a root and its descendants. The first depth is zero. */
export function treeRange(depths: readonly number[], index: number): number[] {
  checkIndex(index, depths.length - 1)
  const rows = [index]
  const depth = depths[index] ?? 0
  for (let i = index + 1; i < depths.length && (depths[i] ?? 0) > depth; i++) rows.push(i)
  return rows
}

/**
 * Clamp a proposed root depth so it has a parent and cannot take over the
 * following branch. Pass moving indices only for a move within the same tree.
 * A gap inside a moving subtree has no legal depth.
 */
export function treeDepth(
  depths: readonly number[],
  index: number,
  requested: number,
  moving: readonly number[] = [],
): number | null {
  checkIndex(index, depths.length)
  if (!Number.isFinite(requested) || !isPreorder(depths)) return null
  const skip = new Set(moving)
  if (skip.has(index) && skip.has(index - 1)) return null
  let before = index - 1,
    after = index
  while (skip.has(before)) before--
  while (skip.has(after)) after++
  const min = depths[after] ?? 0
  const max = (depths[before] ?? -1) + 1
  return min > max ? null : Math.max(min, Math.min(max, Math.round(requested)))
}

/** A fixed row size or an offset lookup for each boundary 0..count. */
export type VirtualSize = number | ((index: number) => number)

/** Nearest absolute gap, including offscreen rows. Measured offsets use binary search. */
export function virtualIndex(offset: number, count: number, size: VirtualSize): number {
  checkIndex(count, Number.MAX_SAFE_INTEGER)
  if (!Number.isFinite(offset)) throw new RangeError('Expected a finite offset')
  if (typeof size === 'number') {
    if (!(size > 0 && Number.isFinite(size))) throw new RangeError('Expected a positive row size')
    return Math.max(0, Math.min(count, Math.round(offset / size)))
  }
  let low = 0,
    high = count
  while (low < high) {
    const middle = low + Math.floor((high - low) / 2)
    const start = size(middle)
    const end = size(middle + 1)
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start)
      throw new RangeError('Expected finite, ordered virtual boundaries')
    if (offset - start < (end - start) / 2) high = middle
    else low = middle + 1
  }
  return low
}

/** Return signed pixels per second in a linear edge ramp. */
export function edgeVelocity(point: DragPoint, rect: DragRect, edge = 40, speed = 720): DragPoint {
  const x = point.x - rect.left,
    y = point.y - rect.top
  if (x < 0 || y < 0 || x > rect.width || y > rect.height) return { x: 0, y: 0 }
  function axis(offset: number, length: number) {
    const band = Math.min(edge, length / 2)
    if (band <= 0 || speed <= 0) return 0
    if (offset < band) return (offset / band - 1) * speed
    if (length - offset < band) return (1 - (length - offset) / band) * speed
    return 0
  }
  return { x: axis(x, rect.width), y: axis(y, rect.height) }
}

/** Return a score (higher wins) or null to exclude the candidate. */
export type Collision =
  | 'pointer'
  | 'overlap'
  | 'closest'
  | ((candidate: {
      point: DragPoint
      drag: DragRect
      rect: DragRect
      index: number
    }) => number | null)

/** First highest scoring target, or -1. Closest intentionally includes remote targets. */
export function collisionIndex(
  point: DragPoint,
  drag: DragRect,
  rects: readonly DragRect[],
  collision: Collision = 'pointer',
): number {
  let best = -Infinity,
    winner = -1
  for (const [index, rect] of rects.entries()) {
    if (rect.width <= 0 || rect.height <= 0) continue
    const { left, top, width, height } = rect
    let score: number | null
    if (typeof collision === 'function') score = collision({ point, drag, rect, index })
    else if (collision === 'closest')
      score = -Math.hypot(left + width / 2 - point.x, top + height / 2 - point.y)
    else if (collision === 'overlap') {
      const w = Math.min(left + width, drag.left + drag.width) - Math.max(left, drag.left)
      const h = Math.min(top + height, drag.top + drag.height) - Math.max(top, drag.top)
      score = w > 0 && h > 0 ? w * h : null
    } else
      score =
        point.x >= left && point.x <= left + width && point.y >= top && point.y <= top + height
          ? 1
          : null
    if (score !== null && score > best) {
      best = score
      winner = index
    }
  }
  return winner
}
