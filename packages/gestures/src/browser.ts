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

interface MoveContact {
  order: number
  move: ((event: PointerEvent) => void) | undefined
}

// WindowProxy identity survives iframe navigation, but its listeners do not.
const movesByDocument = new WeakMap<Document, ReturnType<typeof createMoves>>()

function createMoves(doc: Document, view: Window & typeof globalThis) {
  const routes = new Map<number, MoveContact[]>()
  const controller = new view.AbortController()
  function dispatch(event: PointerEvent) {
    const route = routes.get(event.pointerId)
    if (!route) return
    for (const contact of route) {
      try {
        contact.move?.(event)
      } catch (error) {
        // Match independent DOM listeners: report the failure and continue dispatch.
        if (typeof view.reportError === 'function') view.reportError(error)
        else
          view.queueMicrotask(() => {
            throw error
          })
      }
    }
  }
  view.addEventListener('pointermove', dispatch, { capture: true, signal: controller.signal })
  return {
    count: 0,
    next: 0,
    add(id: number, contact: MoveContact) {
      // Presses bubble from inside out, but moves follow original binding order.
      const route = [...(routes.get(id) ?? []), contact]
      routes.set(
        id,
        route.sort((a, b) => a.order - b.order),
      )
    },
    remove(id: number, contact: MoveContact) {
      // Invalidate this press even in a dispatch already in progress.
      contact.move = undefined
      const route = routes.get(id)?.filter((other) => other !== contact)
      if (route?.length) routes.set(id, route)
      else routes.delete(id)
    },
    dispose() {
      controller.abort()
      movesByDocument.delete(doc)
    },
  }
}

/** Bind pointer and optional wheel recognition to an element. */
export function gestures(element: Element, options: WebGestureOptions = {}): GestureBinding {
  const doc = element.ownerDocument
  const view = doc.defaultView
  if (!view) throw new Error('Expected a document with a window')
  const abort = new view.AbortController()
  const { signal } = abort
  const contacts = new Map<number, MoveContact>()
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
  const moves = movesByDocument.get(doc) ?? createMoves(doc, view)
  movesByDocument.set(doc, moves)
  const order = moves.next++
  const move = (e: PointerEvent) => pointer(e, 'move')
  moves.count++
  function position(e: MouseEvent) {
    const rect = options.local ? readBounds() : undefined
    return { x: e.clientX - (rect?.x ?? 0), y: e.clientY - (rect?.y ?? 0) }
  }
  function release(id: number) {
    const contact = contacts.get(id)
    if (!contact) return
    contacts.delete(id)
    moves.remove(id, contact)
    if (element.hasPointerCapture(id)) element.releasePointerCapture(id)
    if (!contacts.size) box = undefined
  }
  function clear() {
    view?.clearTimeout(timer)
    timer = undefined
    for (const id of contacts.keys()) release(id)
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
    if (signal.aborted) return
    abort.abort()
    moves.count--
    if (moves.count === 0) moves.dispose()
    clear()
    model.destroy()
  }
  function pointer(e: PointerEvent, type: ContactInput['type']) {
    const id = e.pointerId
    const active = contacts.get(id)
    if (type === 'down') {
      if (active || !(options.accept?.(e) ?? e.button === 0)) return
      // accept() can synchronously destroy this binding or start the same ID.
      if (signal.aborted || contacts.has(id)) return
      if (!contacts.size) {
        const rect = element.getBoundingClientRect()
        // A host measurement can also reenter the binding.
        if (signal.aborted || contacts.has(id)) return
        if (!contacts.size) box = rect
      }
      const contact = { order, move }
      contacts.set(id, contact)
      moves.add(id, contact)
      // Window listeners also handle hosts where pointer capture is unavailable.
      if (!captured.has(e)) {
        try {
          element.setPointerCapture(id)
          captured.add(e)
        } catch {}
      }
    } else if (!active) return
    run(() => model.input({ type, id, time: clock(), ...position(e), pointerType: e.pointerType }))
    if (type === 'up' && contacts.get(id) === active) release(id)
  }
  element.addEventListener('pointerdown', (e) => pointer(e as PointerEvent, 'down'), { signal })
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
