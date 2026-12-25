import { ready, stationary } from './rules.ts'
import { directionOf, distance, track } from './tracking.ts'
import type {
  ContactInput,
  GestureController,
  GestureEvent,
  GestureFrame,
  GestureInput,
  GestureOptions,
  GestureRule,
  WheelInput,
} from './types.ts'

/** Recognize normalized contact samples without timers or platform APIs. */
export function createGestures(options: GestureOptions = {}): GestureController {
  return createEngine(options).controller
}

// The DOM adapter can lose a single capture. Only "multi" streams are independent.
export function createEngine(options: GestureOptions) {
  let destroyed = false
  let generation = 0
  const rules: GestureRule[] = (options.recognizers ?? ['pan']).map((r) =>
    typeof r === 'string' ? { name: r } : { ...r },
  )
  for (const rule of rules) {
    if (rule.name === 'custom' && typeof rule.recognize !== 'function')
      throw new TypeError('Custom gesture requires recognize')
    for (const field of [
      'delay',
      'threshold',
      'radius',
      'interval',
      'inset',
      'maxDuration',
      'minSpeed',
      'sensitivity',
      'priority',
    ] as const) {
      const value = rule[field]
      if (value !== undefined && (!Number.isFinite(value) || (field !== 'priority' && value < 0)))
        throw new RangeError(`Invalid ${field}`)
    }
  }
  let clock = -Infinity
  let processing = false
  const queue: { time: number; action: () => void }[] = []
  const independent = rules.filter((r) => r.name === 'multi')
  const wheels = rules
    .filter((r) => r.name === 'wheel')
    .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))
  const shared = rules.filter((r) => r.name !== 'wheel' && r.name !== 'multi')
  const group = createGroup({ ...options, recognizers: shared })
  const streams = new Map<number, ReturnType<typeof createGroup>>()
  function consume(sample: GestureInput) {
    const token = generation
    group.advance(sample.time)
    if (token !== generation) return
    if (sample.type === 'wheel') {
      for (const rule of wheels) {
        if (token !== generation) break
        const event = wheelEvent(sample, rule)
        if (rule.when && !rule.when(event)) continue
        if (token !== generation) break
        options.onGesture?.(event)
        if (options.mode && options.mode !== 'simultaneous') break
      }
      return
    }
    if (independent.length) {
      if (sample.type === 'down' && !streams.has(sample.id))
        streams.set(sample.id, createGroup({ ...options, recognizers: independent }))
      streams.get(sample.id)?.input(sample)
      if (sample.type === 'up') streams.delete(sample.id)
    }
    if (token === generation && shared.length) group.input(sample)
  }
  function reset(reason?: string) {
    generation++
    queue.length = 0
    const channels = [group, ...streams.values()]
    streams.clear()
    const cancelled = channels.flatMap((channel) => channel.reset(clock))
    if (reason !== undefined) {
      for (const notify of cancelled) notify(reason)
    }
  }
  function perform(time: number, action: () => void) {
    if (!Number.isFinite(time) || time < (queue.at(-1)?.time ?? clock))
      throw new RangeError('Expected monotonic time in milliseconds')
    // A nested sample must see all channels after the previous frame has finished.
    if (processing) {
      queue.push({ time, action })
      return
    }
    processing = true
    try {
      clock = time
      action()
      for (let next = queue.shift(); next; next = queue.shift()) {
        clock = next.time
        next.action()
      }
    } catch (error) {
      reset()
      throw error
    } finally {
      processing = false
    }
  }
  function interrupt(id: number, reason: string, time: number) {
    if (destroyed) return
    perform(time, () => {
      const stream = streams.get(id)
      streams.delete(id)
      const cancelled = group.reset(clock)
      if (stream) cancelled.push(...stream.reset(clock))
      for (const notify of cancelled) notify(reason)
    })
  }
  const controller: GestureController = {
    input(sample) {
      if (destroyed) return
      const numbers = sample.type === 'wheel' ? [sample.deltaX, sample.deltaY] : [sample.id]
      if (![sample.x, sample.y, ...numbers].every(Number.isFinite))
        throw new RangeError('Non-finite gesture sample')
      perform(sample.time, () => consume(sample))
    },
    advance(time) {
      if (destroyed) return
      perform(time, () => group.advance(time))
    },
    nextDeadline: group.nextDeadline,
    cancel: (reason = 'cancelled') => {
      if (!destroyed) reset(reason)
    },
    destroy: () => {
      if (destroyed) return
      destroyed = true
      reset('destroyed')
    },
  }
  return { controller, interrupt, hasIndependent: independent.length > 0 }
}

function createGroup(options: GestureOptions) {
  const { mode = 'simultaneous' } = options
  const rules: GestureRule[] = (options.recognizers ?? ['pan']).map((r) =>
    typeof r === 'string' ? { name: r } : { ...r },
  )
  let step = 0
  let claimed = false
  if (mode !== 'sequence') rules.sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0))
  const active = new Set<GestureRule>()
  const held = new Set<GestureRule>()
  let winner: GestureRule | undefined
  let tracker = track()
  let last: GestureFrame | undefined
  const pending = new Map<GestureRule, { frame: GestureFrame; deadline: number }>()
  let deferred: { frame: GestureFrame; rule: GestureRule } | undefined

  function emit(
    rule: GestureRule,
    frame: GestureFrame,
    phase: GestureEvent['phase'],
    reason?: string,
  ) {
    const { name, key = name } = rule
    const direction = name === 'flick' ? directionOf(frame.velocity) : frame.direction
    options.onGesture?.({ ...frame, name, key, phase, direction, ...(reason ? { reason } : {}) })
  }
  function flushTap() {
    const single = deferred
    deferred = undefined
    if (single) emit(single.rule, single.frame, 'end')
  }
  function matchTaps(frame: GestureFrame, candidates: GestureRule[]) {
    if (claimed || candidates.some((rule) => rule.name !== 'tap' && rule.name !== 'doubleTap')) {
      return candidates.filter((rule) => rule.name !== 'tap' && rule.name !== 'doubleTap')
    }
    if (!candidates.length) return candidates
    const matches = candidates.filter((rule) => {
      if (rule.name !== 'doubleTap') return true
      const previous = pending.get(rule)?.frame
      if (
        previous &&
        previous.contacts[0]?.pointerType === frame.contacts[0]?.pointerType &&
        distance(previous.center, frame.center) <= (rule.radius ?? 24)
      ) {
        pending.delete(rule)
        return true
      }
      pending.set(rule, { frame, deadline: frame.time + (rule.interval ?? 300) })
      return false
    })
    if (mode !== 'exclusive') return matches
    // All exclusive candidates compete for a single pair of releases.
    const double = matches.find((rule) => rule.name === 'doubleTap')
    if (double) {
      pending.clear()
      deferred = undefined
      return [double]
    }
    for (const [rule, entry] of pending) if (entry.frame !== frame) pending.delete(rule)
    const single = matches[0]
    const previous = deferred
    deferred = pending.size && single ? { frame, rule: single } : undefined
    if (previous) emit(previous.rule, previous.frame, 'end')
    return pending.size ? [] : matches
  }

  function dispatch(frame: GestureFrame) {
    const session = tracker
    const finished = tracker.empty()
    const candidates = rules.filter((rule, index) => {
      if (session !== tracker) return false
      if (mode === 'sequence' && index !== step && !active.has(rule)) return false
      if (winner && rule !== winner) return false
      if (rule.when && !rule.when(frame)) {
        if (active.delete(rule)) emit(rule, frame, 'cancel', 'condition')
        return false
      }
      if (session !== tracker) return false
      if (active.has(rule)) return true
      if (frame.source === 'timer' && rule.name !== 'longPress') return false
      if (!finished && (rule.name === 'swipe' || rule.name === 'flick')) return false
      return ready(rule, frame, options.bounds)
    })
    if (session !== tracker) return
    const eligible = finished ? matchTaps(frame, candidates) : candidates
    if (session !== tracker) return
    const selected =
      mode === 'simultaneous'
        ? eligible
        : mode === 'sequence'
          ? eligible.slice(-1)
          : eligible.slice(0, 1)
    if (mode === 'sequence' && selected[0] && selected[0] === rules[step]) step++
    if (mode === 'race') winner ??= selected[0]
    for (const rule of active) {
      if (!selected.includes(rule)) {
        active.delete(rule)
        if (mode === 'sequence') emit(rule, frame, 'end')
        else emit(rule, frame, 'cancel', 'preempted')
      }
    }
    for (const rule of selected) {
      if (session !== tracker) return
      const { name } = rule
      const ending =
        finished ||
        ((name === 'pinch' || name === 'rotate') &&
          frame.contacts.length === 2 &&
          frame.source === 'up')
      if (name === 'swipe' || name === 'flick' || name === 'tap' || name === 'doubleTap') {
        emit(rule, frame, 'end')
        continue
      }
      if (!active.has(rule)) {
        claimed = true
        active.add(rule)
        emit(rule, frame, 'start')
      } else if (!ending && frame.source !== 'timer') emit(rule, frame, 'update')
      if (ending && session === tracker) {
        active.delete(rule)
        emit(rule, frame, 'end')
      }
    }
  }

  function nextDeadline() {
    let due = Infinity
    for (const entry of pending.values()) due = Math.min(due, entry.deadline)
    if (!last) return due === Infinity ? undefined : due
    for (const rule of rules) {
      if (rule.name === 'longPress' && !held.has(rule) && stationary(rule, last))
        due = Math.min(due, last.time - last.duration + (rule.delay ?? 500))
    }
    return due === Infinity ? undefined : due
  }
  function advance(time: number) {
    let due = nextDeadline()
    while (due !== undefined && due <= time) {
      let expired = false
      for (const [rule, entry] of pending) {
        if (entry.deadline === due) {
          pending.delete(rule)
          expired = true
        }
      }
      if (expired) {
        if (!pending.size) flushTap()
      } else if (last) {
        for (const rule of rules) {
          if (rule.name === 'longPress' && last.time - last.duration + (rule.delay ?? 500) <= due)
            held.add(rule)
        }
        last = {
          ...last,
          time: due,
          duration: due - (last.time - last.duration),
          velocity: { x: 0, y: 0 },
          delta: { x: 0, y: 0 },
          speed: 0,
          source: 'timer',
        }
        dispatch(last)
      }
      due = nextDeadline()
    }
  }
  function input(sample: ContactInput) {
    const frame = tracker.record(sample)
    if (!frame) return
    last = frame
    dispatch(frame)
    if (tracker.empty()) finish()
  }
  function finish() {
    tracker = track()
    last = undefined
    winner = undefined
    step = 0
    claimed = false
    held.clear()
    active.clear()
  }
  function reset(time: number) {
    const frame =
      last && time > last.time
        ? { ...last, time, duration: last.duration + (time - last.time) }
        : last
    const cancelled = frame
      ? [...active].map((rule) => (reason: string) => emit(rule, frame, 'cancel', reason))
      : []
    pending.clear()
    deferred = undefined
    finish()
    return cancelled
  }
  return { input, advance, nextDeadline, reset }
}

function wheelEvent(sample: WheelInput, rule: GestureRule): GestureEvent {
  const { time, x, y, ctrlKey = false } = sample
  const center = { x, y }
  const delta = { x: sample.deltaX, y: sample.deltaY }
  const scale = ctrlKey
    ? Math.exp(Math.max(-10, Math.min(10, -delta.y * (rule.sensitivity ?? 0.002))))
    : 1
  const translation = ctrlKey ? { x: 0, y: 0 } : delta
  const transform = {
    x: x * (1 - scale) + translation.x,
    y: y * (1 - scale) + translation.y,
    scale,
    rotation: 0,
  }
  return {
    name: 'wheel',
    key: rule.key ?? 'wheel',
    phase: 'end',
    source: 'wheel',
    pairScale: 1,
    pairRotation: 0,
    contacts: [],
    id: -1,
    ctrlKey,
    time,
    duration: 0,
    center,
    origin: center,
    delta,
    translation,
    transform,
    scale,
    rotation: 0,
    velocity: { x: 0, y: 0 },
    direction: directionOf(delta),
    speed: 0,
    maxDistance: 0,
    maxContacts: 0,
  }
}

/** Fresh options for common combinations. Override the returned fields before binding. */
export function gesturePreset(
  name: 'viewport' | 'holdThenPan' | 'tapOrDoubleTap' | 'panOrHold',
): GestureOptions {
  switch (name) {
    case 'viewport':
      return { mode: 'simultaneous', recognizers: ['transform', 'wheel'] }
    case 'holdThenPan':
      return { mode: 'sequence', recognizers: ['longPress', 'pan'] }
    case 'tapOrDoubleTap':
      return { mode: 'exclusive', recognizers: ['doubleTap', 'tap'] }
    case 'panOrHold':
      return { mode: 'race', recognizers: ['pan', 'longPress', 'tap'] }
  }
}
