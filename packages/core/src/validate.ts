import type { DragInput, DragOptions, Point } from './types.ts'

export function isPoint(point: Point) {
  return Number.isFinite(point?.x) && Number.isFinite(point?.y)
}

export function validInput(input: DragInput) {
  return isPoint(input) && Number.isFinite(input.time)
}

function range(name: string, n: number | undefined, min = 0, max = Infinity) {
  if (n !== undefined && (!Number.isFinite(n) || n < min || n > max)) {
    throw new RangeError(`Invalid ${name}: ${n}`)
  }
}

export function validateOptions(o: DragOptions) {
  if (o.position && !isPoint(o.position)) throw new RangeError('Invalid position')
  const b = o.bounds
  if (
    b &&
    (![b.left, b.top, b.right, b.bottom].every(Number.isFinite) ||
      b.left > b.right ||
      b.top > b.bottom)
  )
    throw new RangeError('Invalid bounds')
  if (typeof o.axis === 'number') range('axis', o.axis, -Infinity)
  range('resistance', o.resistance)
  range('switchThreshold', o.switchThreshold)
  range('deadZone', o.deadZone)
  if (typeof o.sensitivity === 'number') range('sensitivity', o.sensitivity, -Infinity)
  else if (o.sensitivity && !isPoint(o.sensitivity)) throw new RangeError('Invalid sensitivity')
  if (typeof o.threshold === 'number') range('threshold', o.threshold)
  else if (o.threshold) for (const n of Object.values(o.threshold)) range('threshold', n)
  if (typeof o.inertia === 'object') {
    const i = o.inertia
    range('mass', i.mass, Number.MIN_VALUE)
    range('friction', i.friction)
    range('deceleration', i.deceleration)
    range('minSpeed', i.minSpeed)
    range('maxSpeed', i.maxSpeed)
    range('maxDuration', i.maxDuration)
  }
  if (typeof o.bounce === 'object') {
    range('elasticity', o.bounce.elasticity, 0, 1)
    range('restitution', o.bounce.restitution, 0, 1)
  }
  if (typeof o.snap === 'number') range('snap', o.snap)
  if (typeof o.snap === 'object') {
    range('snap threshold', o.snap.threshold)
    const grid = o.snap.grid
    if (typeof grid === 'number') range('grid', grid)
    else if (grid) {
      range('grid.x', grid.x)
      range('grid.y', grid.y)
    }
    if (o.snap.points?.some((p) => !isPoint(p))) throw new RangeError('Invalid snap point')
  }
  for (const spring of [o.snap, o.bounce]) {
    if (typeof spring !== 'object') continue
    range('mass', spring.mass, Number.MIN_VALUE)
    range('stiffness', spring.stiffness, Number.MIN_VALUE)
    range('damping', spring.damping)
    range('restDistance', spring.restDistance)
    range('restSpeed', spring.restSpeed)
    range('maxDuration', spring.maxDuration)
  }
}
