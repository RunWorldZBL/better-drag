import type { Bounds, Point } from './types.ts'
import { isPoint } from './validate.ts'
/** Signed clockwise angle in degrees from the positive x axis, in [-180, 180]. */
export function angleBetween(origin: Point, point: Point) {
  return (Math.atan2(point.y - origin.y, point.x - origin.x) * 180) / Math.PI
}

/** Convert a radius and clockwise degrees into screen coordinates. */
export function pointAtAngle(origin: Point, radius: number, degrees: number): Point {
  const radians = (degrees * Math.PI) / 180
  return { x: origin.x + radius * Math.cos(radians), y: origin.y + radius * Math.sin(radians) }
}

/** Project onto a ring or keep points within a disk. A ring's center projects to its right edge. */
export function constrainToCircle(
  center: Point,
  radius: number,
  mode: 'ring' | 'disk' = 'ring',
): (point: Point) => Point {
  if (!isPoint(center) || radius < 0 || !Number.isFinite(radius))
    throw new RangeError('Invalid circle')
  return (point) => {
    const x = point.x - center.x,
      y = point.y - center.y
    const distance = Math.hypot(x, y)
    if (mode === 'disk' && distance <= radius) return point
    if (!distance) return { x: center.x + radius, y: center.y }
    return { x: center.x + (radius * x) / distance, y: center.y + (radius * y) / distance }
  }
}

/** Find the nearest point along a polyline, optionally connecting the last vertex to the first. */
export function constrainToPath(points: readonly Point[], closed = false): (point: Point) => Point {
  const first = points[0]
  if (!first || points.some((point) => !isPoint(point)))
    throw new RangeError('A path needs finite vertices')
  const segments = points
    .slice(1)
    .concat(closed ? [first] : [])
    .map((end, index) => {
      const start = points[index] ?? first
      const x = end.x - start.x,
        y = end.y - start.y
      return { start, x, y, length2: x * x + y * y }
    })
  return (point) => {
    let nearest: Point = first
    let best = Infinity
    for (const { start, x, y, length2 } of segments) {
      if (!length2) continue
      const fraction = Math.max(
        0,
        Math.min(1, ((point.x - start.x) * x + (point.y - start.y) * y) / length2),
      )
      const px = start.x + fraction * x,
        py = start.y + fraction * y
      const distance = (point.x - px) ** 2 + (point.y - py) ** 2
      if (distance < best) {
        nearest = { x: px, y: py }
        best = distance
      }
    }
    return nearest
  }
}

/** Nearest position inside the closed rectangle. */
export function clampToBounds(point: Point, bounds?: Bounds): Point {
  if (!bounds) return point
  return {
    x: Math.max(bounds.left, Math.min(bounds.right, point.x)),
    y: Math.max(bounds.top, Math.min(bounds.bottom, point.y)),
  }
}

/** Project a delta onto a line through the origin. Angles are clockwise degrees. */
export function projectAxis(delta: Point, axis: import('./types.ts').Axis): Point {
  if (axis === 'x') return { x: delta.x, y: 0 }
  if (axis === 'y') return { x: 0, y: delta.y }
  if (typeof axis !== 'number') return delta
  const a = (axis * Math.PI) / 180
  const x = Math.cos(a),
    y = Math.sin(a)
  const distance = delta.x * x + delta.y * y
  return { x: distance * x, y: distance * y }
}
