import { createDragSession, type DragInput, type DragOptions } from '../../core/src/index.ts'
import { type ContactInput, createGestures, type GestureEvent } from '../../gestures/src/model.ts'

/** The touch fields consumed by the responder adapter, in logical screen units. */
export interface NativeSample {
  readonly identifier: number
  readonly pageX: number
  readonly pageY: number
  readonly force?: number | undefined
}

/** Native behavior shares the core drag options. */
export interface NativeDragOptions extends DragOptions {
  /** Extra contacts are ignored unless cancellation or a transform is explicitly selected. */
  secondPointer?: 'ignore' | 'cancel' | 'transform'
  /** Accessibility increment in logical units on the configured axis, default 10. */
  accessibilityStep?: number
  /** Automatic mode moves an Animated.View. Other modes only report results. */
  mode?: 'auto' | 'controlled' | 'events'
  /** Temporarily disable the responder and cancel an active drag. */
  disabled?: boolean
  /** Yield to a parent scroll view while dragging. Defaults to false after activation. */
  allowTermination?: boolean
  /** Transform in screen coordinates, including focal point, scale, and continuous rotation. */
  onTransform?: (event: GestureEvent) => void
}

/** Normalize a native contact into a shared gesture input. */
export function nativeContact(
  touch: NativeSample,
  type: ContactInput['type'],
  time: number,
): ContactInput {
  return { id: touch.identifier, x: touch.pageX, y: touch.pageY, time, pointerType: 'touch', type }
}

/** Adapt responder samples to deterministic drag and transform sessions. Time is monotonic ms. */
export function createNativeDrag(options: NativeDragOptions = {}) {
  const session = createDragSession(options)
  if (options.disabled) session.disable()
  const contacts = new Map<number, NativeSample>()
  let transformed = false
  let destroyed = false
  let policy = options.secondPointer
  const gestures = createGestures({
    // Gate recognition itself so a preceding single-finger pan cannot consume start.
    recognizers: [{ name: 'transform', when: (frame) => frame.maxContacts >= 2 }],
    onGesture: (e) => options.onTransform?.(e),
  })
  function clear(reason: string) {
    contacts.clear()
    transformed = false
    gestures.cancel(reason)
  }
  session.on('cancel', (e) => clear(e.reason ?? 'cancel'))
  function cancel(reason = 'cancel') {
    if (!session.cancel(reason)) clear(reason)
  }
  function center(time: number): DragInput {
    const [first, second] = contacts.values()
    if (!first) throw new Error('A contact is required')
    return {
      id: first.identifier,
      x: second ? (first.pageX + second.pageX) / 2 : first.pageX,
      y: second ? (first.pageY + second.pageY) / 2 : first.pageY,
      time,
      pointerType: 'touch',
      ...(first.force !== undefined ? { pressure: first.force } : {}),
    }
  }
  function update(touches: readonly NativeSample[], time: number, ending: boolean) {
    let changed = false
    for (const touch of touches) {
      if (!contacts.has(touch.identifier)) continue
      changed = true
      contacts.set(touch.identifier, touch)
      if (policy === 'transform') gestures.input(nativeContact(touch, ending ? 'up' : 'move', time))
    }
    if (!changed || !contacts.size) return
    const point = center(time)
    if (!ending) {
      session.move(point)
      return
    }
    for (const touch of touches) contacts.delete(touch.identifier)
    if (contacts.size) {
      session.move(point)
      if (contacts.size) session.rebase(center(time))
    } else {
      if (transformed && !session.active) cancel('transform')
      else session.up(point)
      transformed = false
    }
  }
  return {
    session,
    cancel,
    accessibility(action: string, time: number) {
      if (action === 'escape') {
        cancel('escape')
        return true
      }
      if (action !== 'increment' && action !== 'decrement') return false
      const step = (options.accessibilityStep ?? 10) * (action === 'increment' ? 1 : -1)
      const down = { x: 0, y: 0, time, pointerType: 'keyboard' } as const
      if (contacts.size || !session.down(down)) return false
      return session.up({ ...down, ...(options.axis === 'y' ? { y: step } : { x: step }) })
    },
    destroy() {
      destroyed = true
      try {
        session.destroy()
      } finally {
        contacts.clear()
        gestures.destroy()
        options = {}
      }
    },
    updateOptions(patch: Partial<NativeDragOptions>) {
      if (destroyed) return
      session.updateOptions(patch)
      options = { ...options, ...patch }
      if ('disabled' in patch) {
        if (options.disabled) session.disable()
        else session.enable()
      }
    },
    start(touches: readonly NativeSample[], time: number) {
      for (const touch of touches) {
        if (destroyed || contacts.has(touch.identifier)) continue
        if (!contacts.size) {
          policy = options.secondPointer
          contacts.set(touch.identifier, touch)
          const point = center(time)
          contacts.clear()
          if (!session.down(point)) return
          contacts.set(touch.identifier, touch)
        } else if (policy === 'cancel') return cancel('second-pointer')
        else if (policy === 'transform') {
          transformed = true
          contacts.set(touch.identifier, touch)
          session.rebase(center(time))
        } else continue
        if (policy === 'transform') gestures.input(nativeContact(touch, 'down', time))
      }
    },
    move(touches: readonly NativeSample[], time: number) {
      update(touches, time, false)
    },
    end(touches: readonly NativeSample[], time: number) {
      update(touches, time, true)
    },
  }
}
