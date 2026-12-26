import { clampToBounds, projectAxis } from './geometry.ts'
import { capSpeed, coast, snapPoint, spring } from './physics.ts'
import type {
  DragAction,
  DragEvent,
  DragEventType,
  DragHandler,
  DragInput,
  DragOptions,
  DragPhase,
  DragSession,
  Movement,
  Point,
  PointerType,
  SpringOptions,
} from './types.ts'
import { isPoint, validateOptions, validInput } from './validate.ts'

const thresholds = { mouse: 3, touch: 6, pen: 2, keyboard: 0 }
const zero = { x: 0, y: 0 }
function subtract(a: Point, b: Point): Point {
  return { x: a.x - b.x, y: a.y - b.y }
}
function add(a: Point, b: Point): Point {
  return { x: a.x + b.x, y: a.y + b.y }
}
function nonzero(p: Point) {
  return p.x !== 0 || p.y !== 0
}
function residual(delta: number, used: number, scale: number, start: number) {
  if (!scale || !used) return delta
  const difference = delta - used / scale
  // A round trip through scaled absolute coordinates loses a few ulps.
  const tolerance = 4 * Number.EPSILON * Math.max(Math.abs(delta), Math.abs(start / scale))
  return Math.abs(difference) <= tolerance ? 0 : difference
}
function direction({ x, y }: Point): DragEvent['direction'] {
  if (!x && !y) return 'none'
  if (Math.abs(x) >= Math.abs(y)) return x < 0 ? 'left' : 'right'
  return y < 0 ? 'up' : 'down'
}

// Internal to the package. Paused input and release callbacks can hide unfinished work
// behind a public phase that is not 'dragging' or an animation.
const pendingWork = Symbol.for('better-drag.session.pendingWork')
export function hasPendingWork(session: DragSession) {
  if (pendingWork in session) return Boolean(session[pendingWork])
  return !['idle', 'disabled', 'destroyed'].includes(session.phase)
}

/** A deterministic drag driven entirely by host input and frame timestamps. */
export function createDragSession(options: DragOptions = {}): DragSession {
  return createBoundSession(options)
}

// Detach dependent input first. Notify it only after the source has painted its restoration.
export function createBoundSession(
  options: DragOptions,
  prepareCancel?: (reason: string) => (() => void) | undefined,
): DragSession {
  validateOptions(options)
  const origin = Object.freeze(add(options.position ?? zero, zero))
  let position = clampToBounds(origin, options.bounds)
  let initial = position
  let input: DragInput = { ...zero, time: 0 }
  let anchor = input
  let transferred = false
  let pointerType: PointerType = 'mouse'
  let phase: DragPhase = 'idle'
  let time = 0
  let velocity = zero
  let history: DragInput[] = []
  function sample() {
    const value = { ...position, time }
    const last = history.at(-1)
    if (last?.time === time) history.pop()
    while (history.length > 0 && (history.length >= 16 || time - (history[0]?.time ?? time) > 100))
      history.shift()
    history.push(value)
    const first = history[0] ?? value
    const rate = time > first.time ? 1000 / (time - first.time) : 0
    velocity = options.velocity?.([...history]) ?? {
      x: (position.x - first.x) * rate,
      y: (position.y - first.y) * rate,
    }
    if (!isPoint(velocity)) velocity = zero
  }
  let locked: 'x' | 'y' | undefined
  let cross = 0
  let sessionId = 0
  let epoch = 0
  let releasing = false
  let interrupting = 0
  let paused = false
  let disabled = false
  let destroyed = false
  const observers = new Set<(action: DragAction) => void>()
  function record(action: DragAction) {
    if (!destroyed) for (const observer of observers) observer(action)
  }
  const listeners = new Map<DragEventType | '*', Set<DragHandler>>()
  function emit(
    type: DragEventType,
    delta = zero,
    reason?: string,
    remaining = zero,
    remainingVelocity = zero,
    commitOnCancel = false,
  ) {
    const displacement = subtract(position, initial)
    const changed = nonzero(displacement)
    const event: DragEvent = {
      type,
      phase,
      position,
      initial,
      ...position,
      delta,
      displacement,
      velocity,
      remaining,
      remainingVelocity,
      input,
      pointerType,
      time,
      changed,
      commit: changed && (type === 'settled' || (type === 'cancel' && commitOnCancel)),
      angle: (Math.atan2(delta.y, delta.x) * 180) / Math.PI,
      direction: direction(delta),
      speed: Math.hypot(velocity.x, velocity.y),
      sessionId,
      ...(reason !== undefined ? { reason } : {}),
    }
    const key =
      `on${type.charAt(0).toUpperCase()}${type.slice(1)}` as `on${Capitalize<DragEventType>}`
    const stamp = epoch
    options[key]?.(event)
    for (const category of [type, '*'] as const) {
      const handlers = listeners.get(category)
      if (handlers)
        for (const handler of [...handlers]) {
          // A nested position write supersedes this paint, but must not abandon an enclosing up().
          // A phase change alone must still let renderers paint the final position.
          if (type === 'change') {
            if (position !== event.position || sessionId !== event.sessionId) return
          } else if (epoch !== stamp || (type === 'dragMove' && position !== event.position)) return
          if (handlers.has(handler)) handler(event)
        }
    }
  }
  function rebase(next: DragInput) {
    syncStretch()
    if (options.axis !== 'lock') locked = undefined
    cross = 0
    input = anchor = next
    time = next.time
    pointerType = next.pointerType ?? pointerType
    velocity = zero
    history = [{ ...position, time }]
  }
  function owns(next: DragInput) {
    return (
      validInput(next) &&
      (phase === 'dragging' || phase === 'pending') &&
      next.id === input.id &&
      next.time >= time
    )
  }
  function advance(next: DragInput) {
    const stamp = ++epoch
    time = next.time
    const ref = phase === 'pending' ? anchor : input
    const delta = subtract(next, ref)
    input = next
    if (nonzero(delta)) {
      if (phase === 'pending') {
        const threshold =
          typeof options.threshold === 'number'
            ? options.threshold
            : (options.threshold?.[pointerType] ?? thresholds[pointerType])
        if (
          !transferred &&
          Math.hypot(delta.x, delta.y) < Math.max(threshold, options.deadZone ?? 0)
        )
          return false
        phase = 'dragging'
        emit('dragStart')
        if (stamp !== epoch) return false
      }
      const axis = options.axis ?? 'free'
      if (axis === 'lock' || axis === 'dynamic') {
        const primary = Math.abs(delta.x) >= Math.abs(delta.y) ? 'x' : 'y'
        locked ??= primary
        cross = primary === locked ? 0 : cross + delta[primary]
        if (axis === 'dynamic' && Math.abs(cross) >= (options.switchThreshold ?? 6)) {
          locked = primary
          cross = 0
        }
      }
      const factor = options.sensitivity ?? 1
      const resistance = 1 + (options.resistance ?? 0)
      const sx = (typeof factor === 'number' ? factor : factor.x) / resistance
      const sy = (typeof factor === 'number' ? factor : factor.y) / resistance
      const proposal = add(
        add(position, stretch),
        projectAxis({ x: delta.x * sx, y: delta.y * sy }, locked ?? axis),
      )
      const bounded = resist(proposal)
      const used = subtract(bounded, position)
      const remaining = {
        x: residual(delta.x, used.x, sx, position.x),
        y: residual(delta.y, used.y, sy, position.y),
      }
      const hz = time > ref.time ? 1000 / (time - ref.time) : 0
      position = bounded
      sample()
      emit('dragMove', used, undefined, remaining, { x: remaining.x * hz, y: remaining.y * hz })
      if (stamp !== epoch) return false
      if (position === bounded && nonzero(used)) emit('change', used)
    } else if (phase === 'dragging') sample()
    return stamp === epoch && phase === 'dragging'
  }

  let stretch = zero
  function syncStretch() {
    const elasticity =
      typeof options.bounce === 'object'
        ? (options.bounce.elasticity ?? 0.3)
        : options.bounce
          ? 0.3
          : 0
    const offset = subtract(position, clampToBounds(position, options.bounds))
    stretch = elasticity
      ? { x: offset.x * (1 / elasticity - 1), y: offset.y * (1 / elasticity - 1) }
      : zero
  }
  function resist(point: Point) {
    const target = limit(point)
    const elasticity = options.bounce
      ? typeof options.bounce === 'object'
        ? (options.bounce.elasticity ?? 0.3)
        : 0.3
      : 0
    if (!elasticity || !options.bounds) {
      stretch = zero
      return target
    }
    const excess = subtract(point, clampToBounds(point, options.bounds))
    const offset = { x: excess.x * elasticity, y: excess.y * elasticity }
    stretch = subtract(excess, offset)
    return add(target, offset)
  }
  let target = zero
  function snapConfig() {
    return typeof options.snap === 'object'
      ? options.snap
      : options.snap
        ? { grid: options.snap }
        : {}
  }
  function snapTarget() {
    if (!options.snap) return null
    const point = snapPoint({ position, velocity }, snapConfig())
    if (!point) return null
    const axis = locked ?? options.axis ?? 'free'
    return limit(add(position, projectAxis(subtract(point, position), axis)))
  }
  function finish() {
    const next = snapTarget() ?? position
    if (nonzero(subtract(next, position))) return returnTo(next, 'snap')
    settle()
  }
  function returnTo(to: Point, stage: 'bounce' | 'snap') {
    epoch++
    if (options.reducedMotion) {
      const stamp = epoch
      const delta = subtract(to, position)
      position = to
      emit('change', delta)
      if (stamp === epoch) stage === 'bounce' ? finish() : settle()
      return
    }
    elapsed = 0
    resetClock = false
    velocity = zero
    target = to
    phase = stage
    emit(stage === 'bounce' ? 'bounceStart' : 'snapStart')
  }
  function approach(dt: number, config: SpringOptions) {
    const stamp = epoch
    const result = spring({ position, velocity }, target, dt / 1000, config)
    const gap = subtract(target, result.position)
    const done =
      elapsed >= (config.maxDuration ?? 3000) ||
      (Math.hypot(gap.x, gap.y) <= (config.restDistance ?? 0.1) &&
        Math.hypot(result.velocity.x, result.velocity.y) <= (config.restSpeed ?? 1))
    const next = done ? target : phase === 'snap' ? limit(result.position) : result.position
    const delta = subtract(next, position)
    position = next
    velocity = done ? zero : result.velocity
    if (nonzero(delta)) emit('change', delta)
    if (epoch === stamp && done) phase === 'bounce' ? finish() : settle()
  }
  let elapsed = 0
  let resetClock = false
  function moving() {
    return phase === 'inertia' || phase === 'bounce' || phase === 'snap'
  }
  function settle() {
    epoch++
    velocity = zero
    phase = 'idle'
    emit('settled')
  }
  function begin() {
    const edge = clampToBounds(position, options.bounds)
    if (nonzero(subtract(position, edge))) return returnTo(edge, 'bounce')
    const config = options.inertia === true ? {} : options.inertia
    if (config && !options.reducedMotion) {
      velocity = capSpeed(velocity, config.maxSpeed)
      if (Math.hypot(velocity.x, velocity.y) > (config.minSpeed ?? 10)) {
        elapsed = 0
        resetClock = false
        phase = 'inertia'
        emit('inertiaStart')
        return
      }
    }
    finish()
  }
  function frame(now: number) {
    const stamp = ++epoch
    if (resetClock) {
      time = now
      resetClock = false
      return
    }
    const dt = now - time
    time = now
    elapsed += dt
    if (phase === 'snap') return approach(dt, snapConfig())
    if (phase === 'bounce')
      return approach(dt, typeof options.bounce === 'object' ? options.bounce : {})
    const config = typeof options.inertia === 'object' ? options.inertia : {}
    const max = config.maxDuration ?? 5000
    const remainingTime = max - (elapsed - dt)
    if (remainingTime <= 0) return finish()
    let result: Movement
    try {
      result = coast({ position, velocity }, Math.min(dt, remainingTime) / 1000, config)
    } catch (error) {
      if (stamp === epoch) stop('invalid-motion', 'keep')
      throw error
    }
    if (stamp !== epoch) return
    if (!isPoint(result?.position) || !isPoint(result?.velocity))
      return stop('invalid-motion', 'keep')
    const edge = limit(result.position)
    const restitution = options.bounce
      ? typeof options.bounce === 'object'
        ? (options.bounce.restitution ?? 0.4)
        : 0.4
      : 0
    const excess = subtract(result.position, edge)
    const next =
      restitution && nonzero(excess)
        ? limit({ x: edge.x - excess.x * restitution, y: edge.y - excess.y * restitution })
        : edge
    const delta = subtract(next, position)
    position = next
    velocity = capSpeed(
      {
        x: excess.x ? -result.velocity.x * restitution : result.velocity.x,
        y: excess.y ? -result.velocity.y * restitution : result.velocity.y,
      },
      config.maxSpeed,
    )
    if (nonzero(delta)) emit('change', delta)
    if (epoch !== stamp) return
    if (elapsed >= max || Math.hypot(velocity.x, velocity.y) <= (config.minSpeed ?? 10)) finish()
  }
  function stop(reason: string, behavior = options.cancelBehavior ?? 'restore') {
    if (phase === 'idle' && !releasing) return false
    releasing = false
    const stamp = ++epoch
    phase = 'idle'
    const start = initial
    const before = position
    const restored = behavior === 'restore' ? limit(start) : position
    const delta = subtract(restored, position)
    if (nonzero(delta)) position = restored
    const finishCancel = prepareCancel?.(reason)
    try {
      if (epoch === stamp && nonzero(delta)) emit('change', delta)
      if (epoch === stamp) {
        initial = start
        emit('cancel', subtract(position, before), reason, zero, zero, behavior === 'commit')
      }
    } finally {
      finishCancel?.()
    }
    return true
  }
  function limit(next: Point) {
    const proposed =
      options.constrain?.(next, { position, initial, input, phase, velocity }) ?? next
    return clampToBounds(isPoint(proposed) ? proposed : position, options.bounds)
  }
  function interrupt(reason: string) {
    const before = position
    const stamp = epoch + 1
    // The triggering command has already been observed but still has work to do.
    interrupting++
    try {
      stop(reason, 'keep')
    } finally {
      interrupting--
    }
    return !destroyed && epoch === stamp && position === before
  }
  function place(target: Point, reproject = false) {
    // Controlled renderers can echo the visible value, even during elastic overscroll.
    if (destroyed || (!reproject && !nonzero(subtract(target, position)))) return false
    let next = limit(target)
    if (!nonzero(subtract(next, position))) return false
    if (moving() || (releasing && !reproject)) {
      const before = options
      if (!interrupt('programmatic')) return true
      if (before !== options) next = limit(target)
    }
    const delta = subtract(next, position)
    if (!nonzero(delta)) return true
    if (phase === 'idle' && !releasing) initial = position
    position = { x: next.x, y: next.y }
    if (!releasing) rebase(input)
    emit('change', delta)
    return true
  }
  const session: DragSession & { readonly [pendingWork]: boolean } = {
    get [pendingWork]() {
      return interrupting > 0 || releasing || phase !== 'idle'
    },
    get animating() {
      return moving() && !paused
    },
    tick(now) {
      record({ type: 'tick', time: now })
      if (!paused && moving() && Number.isFinite(now) && now > time) frame(now)
      return !paused && moving()
    },
    observe(handler) {
      if (!destroyed) observers.add(handler)
      return () => observers.delete(handler)
    },
    moveTo(point) {
      record({ type: 'moveTo', point })
      place(point)
    },
    moveBy(delta) {
      record({ type: 'moveBy', point: delta })
      place(add(position, delta))
    },
    updateOptions(patch) {
      record({ type: 'updateOptions', options: patch })
      if (destroyed) return
      validateOptions(patch)
      const axisChanged = 'axis' in patch && patch.axis !== options.axis
      if (axisChanged) {
        stretch = zero
        locked = undefined
        cross = 0
      }
      const hardEdge = 'bounce' in patch && options.bounce && !patch.bounce && !moving()
      const old = options.bounds
      const boundsChanged =
        'bounds' in patch &&
        (old?.left !== patch.bounds?.left ||
          old?.top !== patch.bounds?.top ||
          old?.right !== patch.bounds?.right ||
          old?.bottom !== patch.bounds?.bottom)
      const constraintChanged = 'constrain' in patch && patch.constrain !== options.constrain
      options = { ...options, ...patch }
      if ('bounce' in patch || axisChanged) syncStretch()
      if (patch.position && place(patch.position)) return
      if (boundsChanged || constraintChanged || hardEdge) {
        stretch = zero
        if (!moving()) {
          place(position, true)
          return
        }
        const next = limit(position)
        const delta = subtract(next, position)
        if (nonzero(delta)) {
          const stamp = ++epoch
          position = next
          emit('change', delta)
          if (stamp !== epoch) return
        }
        if (phase === 'bounce') return finish()
        if (phase === 'snap') target = limit(target)
      }
      if (phase === 'snap' && ('snap' in patch || axisChanged)) {
        const point = snapTarget()
        if (!point) return settle()
        if (nonzero(subtract(point, target))) {
          epoch++
          target = point
          elapsed = 0
        }
      }
      if (phase === 'inertia' && (!options.inertia || options.reducedMotion)) return finish()
      if (
        (phase === 'bounce' || phase === 'snap') &&
        (options.reducedMotion || (phase === 'bounce' && !options.bounce))
      ) {
        const stamp = ++epoch
        const delta = subtract(target, position)
        position = target
        if (nonzero(delta)) emit('change', delta)
        if (stamp === epoch) phase === 'bounce' ? finish() : settle()
      }
    },
    reset() {
      record({ type: 'reset' })
      if ((releasing || phase !== 'idle') && !interrupt('reset')) return
      place(origin, true)
    },
    cancel(reason = 'cancel') {
      record({ type: 'cancel', reason })
      return stop(reason)
    },
    get phase() {
      return destroyed ? 'destroyed' : disabled ? 'disabled' : paused ? 'paused' : phase
    },
    get paused() {
      return paused
    },
    pause() {
      record({ type: 'pause' })
      if (!disabled && !destroyed) paused = true
    },
    resume() {
      record({ type: 'resume' })
      if (paused && moving()) resetClock = true
      paused = false
    },
    rebase(next) {
      record({ type: 'rebase', input: next })
      if (validInput(next) && (phase === 'pending' || phase === 'dragging') && next.time >= time)
        rebase(next)
    },
    get enabled() {
      return !destroyed && !disabled
    },
    enable() {
      record({ type: 'enable' })
      if (!destroyed) disabled = false
    },
    disable() {
      record({ type: 'disable' })
      if (destroyed || disabled) return
      disabled = true
      paused = false
      stop('disabled')
    },
    destroy() {
      record({ type: 'destroy' })
      if (destroyed) return
      destroyed = true
      epoch++
      try {
        stop('destroyed')
      } finally {
        listeners.clear()
        observers.clear()
        options = {}
      }
    },
    get active() {
      return phase === 'dragging'
    },
    get origin() {
      return origin
    },
    get position() {
      return position
    },
    get sessionId() {
      return sessionId
    },
    on(type, handler) {
      if (destroyed) return () => {}
      const set = listeners.get(type) ?? new Set<DragHandler>()
      listeners.set(type, set)
      set.add(handler)
      return () => set.delete(handler)
    },
    down(next) {
      record({ type: 'down', input: next })
      if (!validInput(next) || paused || disabled || destroyed) return false
      if ((moving() || releasing) && options.interruptible !== false) interrupt('interrupted')
      if (phase !== 'idle' || releasing || destroyed || paused || disabled) return false
      epoch++
      initial = position
      syncStretch()
      locked = undefined
      cross = 0
      transferred = next.transferred === true
      anchor = next
      input = next
      time = next.time
      pointerType = next.pointerType ?? 'mouse'
      velocity = zero
      history = [{ ...position, time }]
      const id = ++sessionId
      phase = 'pending'
      emit('down')
      return sessionId === id && phase === 'pending'
    },
    move(next) {
      record({ type: 'move', input: next })
      if (!owns(next)) return false
      if (paused) {
        rebase(next)
        return false
      }
      return advance(next)
    },
    up(next) {
      record({ type: 'up', input: next })
      if (!owns(next)) return false
      if (paused) {
        stop('paused')
        return false
      }
      const stamp = epoch + 1
      const activated = advance(next)
      if (stamp !== epoch) return false
      phase = 'idle'
      if (activated) {
        releasing = true
        try {
          emit('release')
        } finally {
          releasing = false
        }
        if (epoch === stamp) begin()
      } else {
        // A tap can interrupt a bounce outside the bounds without starting another drag.
        const edge = clampToBounds(position, options.bounds)
        const delta = subtract(edge, position)
        if (nonzero(delta)) {
          position = edge
          emit('change', delta)
        }
        if (epoch === stamp) emit('tap')
      }
      return activated
    },
  }
  return session
}
