import { createEngine } from './recognition.ts'
import type { ContactInput, GestureOptions, GestureRect } from './types.ts'

/** Web options. The adapter never changes element styles. */
export interface WebGestureOptions extends GestureOptions {
  /** Use the element's top-left corner at first down as origin. Default client coordinates. */
  local?: boolean
  /** Prevent native scrolling/zoom on wheel events if a wheel rule is present. Default false. */
  preventWheel?: boolean
  /** Logical pixels per wheel line (16). Page units use the viewport dimensions. */
  lineHeight?: number
  /** Reject a new contact before capture. Primary mouse button only by default. */
  accept?: (event: PointerEvent) => boolean
}

/** A Web binding owns the event listeners, captures and long-press clock. */
export interface GestureBinding {
  /** Cancel tracked input and release captures without unbinding. */
  cancel: (reason?: string) => void
  /** Cancel and remove all listeners and timers. */
  destroy: () => void
}

// Bubbling ancestors observe the same stream via window without taking capture
// away from the first (innermost) binding that accepted the press.
const captured = new WeakSet<PointerEvent>()

/** Bind pointer and optional wheel recognition to an element. */
export function gestures(element: Element, options: WebGestureOptions = {}): GestureBinding {
  const doc = element.ownerDocument
  const view = doc.defaultView
  if (!view) throw new Error('Expected a document with a window')
  const abort = new view.AbortController()
  const { signal } = abort
  const contacts = new Set<number>()
  let timer: number | undefined
  let box: GestureRect | undefined
  const readBounds = () => box ?? element.getBoundingClientRect()
  const clock = () => view.performance.now()
  const {
    controller: model,
    interrupt,
    hasIndependent,
  } = createEngine({
    ...options,
    bounds:
      options.bounds ??
      (() => {
        const rect = readBounds()
        return options.local ? { x: 0, y: 0, width: rect.width, height: rect.height } : rect
      }),
  })
  function position(e: MouseEvent) {
    const rect = options.local ? readBounds() : undefined
    return { x: e.clientX - (rect?.x ?? 0), y: e.clientY - (rect?.y ?? 0) }
  }
  function release(id: number) {
    contacts.delete(id)
    if (element.hasPointerCapture(id)) element.releasePointerCapture(id)
    if (!contacts.size) box = undefined
  }
  function clear() {
    view?.clearTimeout(timer)
    timer = undefined
    for (const id of contacts) release(id)
  }
  function run(action: () => void) {
    try {
      action()
      view?.clearTimeout(timer)
      const time = model.nextDeadline()
      if (!signal.aborted && time !== undefined)
        timer = view?.setTimeout(
          () => run(() => model.advance(clock())),
          Math.max(0, time - clock()),
        )
    } catch (error) {
      clear()
      throw error
    }
  }
  function cancel(reason?: string) {
    clear()
    model.cancel(reason)
  }
  function lost(id: number, reason: string) {
    if (!contacts.has(id)) return
    if (hasIndependent) release(id)
    else clear()
    run(() => interrupt(id, reason, clock()))
  }
  function destroy() {
    abort.abort()
    clear()
    model.destroy()
  }
  function pointer(e: PointerEvent, type: ContactInput['type']) {
    const id = e.pointerId
    if (type === 'down') {
      if (contacts.has(id) || !(options.accept?.(e) ?? e.button === 0) || signal.aborted) return
      if (!contacts.size) box = element.getBoundingClientRect()
      contacts.add(id)
      // Window listeners also handle hosts where pointer capture is unavailable.
      if (!captured.has(e)) {
        try {
          element.setPointerCapture(id)
          captured.add(e)
        } catch {}
      }
    } else if (!contacts.has(id)) return
    run(() => model.input({ type, id, time: clock(), ...position(e), pointerType: e.pointerType }))
    if (type === 'up') release(id)
  }
  element.addEventListener('pointerdown', (e) => pointer(e as PointerEvent, 'down'), { signal })
  view.addEventListener('pointermove', (e) => pointer(e, 'move'), { signal, capture: true })
  view.addEventListener('pointerup', (e) => pointer(e, 'up'), { signal, capture: true })
  view.addEventListener(
    'pointercancel',
    (e) => {
      lost(e.pointerId, 'pointercancel')
    },
    { signal, capture: true },
  )
  element.addEventListener(
    'lostpointercapture',
    (e) => {
      if (e.target === element) lost((e as PointerEvent).pointerId, 'lostcapture')
    },
    { signal },
  )
  view.addEventListener('blur', () => cancel('blur'), { signal })
  view.addEventListener('pagehide', () => cancel('pagehide'), { signal })
  view.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') cancel('escape')
    },
    { signal },
  )
  doc.addEventListener(
    'visibilitychange',
    () => {
      if (doc.hidden) cancel('hidden')
    },
    { signal },
  )
  if (options.recognizers?.some((r) => (typeof r === 'string' ? r : r.name) === 'wheel')) {
    element.addEventListener(
      'wheel',
      (raw) => {
        const e = raw as WheelEvent
        const line = e.deltaMode === 1 ? (options.lineHeight ?? 16) : 1
        const deltaX = e.deltaX * (e.deltaMode === 2 ? view.innerWidth : line)
        const deltaY = e.deltaY * (e.deltaMode === 2 ? view.innerHeight : line)
        if (options.preventWheel && e.cancelable) e.preventDefault()
        run(() =>
          model.input({
            type: 'wheel',
            time: clock(),
            ...position(e),
            deltaX,
            deltaY,
            ctrlKey: e.ctrlKey,
          }),
        )
      },
      { signal, passive: !options.preventWheel },
    )
  }
  return { cancel, destroy }
}
