import type { InertiaOptions, Movement, Point, SnapOptions, SpringOptions } from './types.ts'

/** Optional starting points for direct precision editing, momentum, and elastic boundaries. */
export const motionPresets = {
  precise: { sensitivity: 0.5, threshold: 1, inertia: false },
  glide: { inertia: { mass: 1, friction: 6, maxSpeed: 2800, minSpeed: 10 } },
  elastic: { bounce: { mass: 1, stiffness: 260, damping: 26, elasticity: 0.3, restitution: 0.4 } },
} as const

export function capSpeed(velocity: Point, max = 5000) {
  const speed = Math.hypot(velocity.x, velocity.y)
  return speed > max ? { x: (velocity.x * max) / speed, y: (velocity.y * max) / speed } : velocity
}

// Solve m dv/dt = -friction*v - mass*deceleration until rest. No frame-based multiplier.
export function coast(state: Movement, seconds: number, config: InertiaOptions): Movement {
  if (config.step) return config.step(state, seconds)
  const { position, velocity } = state
  const speed = Math.hypot(velocity.x, velocity.y)
  if (!speed) return state
  const drag = (config.friction ?? 6) / (config.mass ?? 1)
  const brake = config.deceleration ?? 0
  const stop = brake ? (drag ? Math.log1p((speed * drag) / brake) / drag : speed / brake) : Infinity
  const t = Math.min(seconds, stop)
  const lost = drag ? (speed + brake / drag) * -Math.expm1(-drag * t) : brake * t
  const distance = drag ? (lost - brake * t) / drag : t * (speed - lost / 2)
  const fraction = Math.max(0, 1 - lost / speed)
  return {
    position: {
      x: position.x + (velocity.x * distance) / speed,
      y: position.y + (velocity.y * distance) / speed,
    },
    velocity: { x: velocity.x * fraction, y: velocity.y * fraction },
  }
}

// Closed form of the damped oscillator about a stationary target, valid across long frame gaps.
export function spring(state: Movement, target: Point, t: number, config: SpringOptions): Movement {
  const mass = config.mass ?? 1
  const decay = (config.damping ?? 30) / (2 * mass)
  const frequencySquared = (config.stiffness ?? 260) / mass
  const discriminant = decay * decay - frequencySquared
  const w = Math.sqrt(Math.abs(discriminant))
  let c: number, s: number
  if (w < 1e-6) {
    c = Math.exp(-decay * t)
    s = c * t
  } else if (discriminant < 0) {
    const amplitude = Math.exp(-decay * t)
    c = amplitude * Math.cos(w * t)
    s = (amplitude * Math.sin(w * t)) / w
  } else {
    const slow = Math.exp((-decay + w) * t),
      fast = Math.exp((-decay - w) * t)
    c = (slow + fast) / 2
    s = (slow - fast) / (2 * w)
  }
  function axis(key: 'x' | 'y') {
    const x = state.position[key] - target[key]
    const v = state.velocity[key]
    return {
      p: target[key] + x * c + (v + decay * x) * s,
      v: v * c - (decay * v + frequencySquared * x) * s,
    }
  }
  const x = axis('x'),
    y = axis('y')
  return { position: { x: x.p, y: y.p }, velocity: { x: x.v, y: y.v } }
}

/** Find the nearest eligible target. The custom resolver replaces grid and point matching. */
export function snapPoint(state: Movement, options: SnapOptions): Point | null {
  const { position } = state
  let best: Point | null = null
  let distance = options.threshold ?? Infinity
  function consider(candidate: Point) {
    const gap = Math.hypot(position.x - candidate.x, position.y - candidate.y)
    if (gap < distance || (!best && gap === distance)) {
      distance = gap
      best = candidate
    }
  }
  if (options.target) {
    const target = options.target(state)
    if (target) consider(target)
  } else {
    if (options.grid) {
      const grid =
        typeof options.grid === 'number' ? { x: options.grid, y: options.grid } : options.grid
      consider({
        x: grid.x ? Math.round(position.x / grid.x) * grid.x : position.x,
        y: grid.y ? Math.round(position.y / grid.y) * grid.y : position.y,
      })
    }
    if (options.points) for (const point of options.points) consider(point)
  }
  return best
}
