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

type Route = number | 'session'

// Each press and interruptible session gets its own token, even when the
// pointer ID and the binding are the same. An old token is never revived.
interface Recipient {
  order: number
  handle: ((event: Event) => void) | undefined
}

// WindowProxy identity survives iframe navigation, but its listeners do not.
const routesByDocument = new WeakMap<Document, ReturnType<typeof createRoutes>>()

// Keep a small, fixed number of native registration positions for ordinary nested
// layouts. Later bindings share the last position and fan out only while overlapping.
const eagerListeners = 4

function createRoutes(doc: Document, view: Window & typeof globalThis) {
  const routes = new Map<Route, Recipient[]>()
  const pending = new WeakMap<Event, Recipient[]>()
  const listeners: AbortController[] = []
  let next = 0
  // Native callbacks preserve error reporting, propagation and microtask checkpoints.
  // Every listener sees the same route even when a prior callback starts a new press.
  function grow(size: number) {
    while (listeners.length < size) {
      const index = listeners.length
      const dispatch = (event: Event) => {
        if (index === 0) {
          const route = routes.get(
            event.type.startsWith('pointer') ? (event as PointerEvent).pointerId : 'session',
          )
          if (route) pending.set(event, route)
          else pending.delete(event)
        }
        pending.get(event)?.[index]?.handle?.(event)
      }
      const listener = new view.AbortController()
      listeners.push(listener)
      const { signal } = listener
      for (const type of ['pointermove', 'pointerup', 'pointercancel'])
        view.addEventListener(type, dispatch, { capture: true, signal })
      for (const type of ['blur', 'pagehide', 'keydown'])
        view.addEventListener(type, dispatch, { signal })
      doc.addEventListener('visibilitychange', dispatch, { signal })
    }
  }
  function trim(size: number) {
    while (listeners.length > size) listeners.pop()?.abort()
  }
  return {
    count: 0,
    register() {
      const order = next++
      if (order < eagerListeners) grow(order + 1)
      return order
    },
    add(id: Route, contact: Recipient) {
      // Presses bubble from inside out, but active contacts follow original binding order.
      const active = routes.get(id)?.filter((entry) => entry.handle) ?? []
      active.push(contact)
      active.sort((a, b) => a.order - b.order)
      const route: Recipient[] = []
      for (const entry of active) {
        const position = Math.min(entry.order, eagerListeners - 1)
        route[Math.max(position, route.length)] = entry
      }
      grow(route.length)
      routes.set(id, route)
    },
    remove(id: Route, contact: Recipient) {
      // Invalidate this press even in a dispatch already in progress.
      contact.handle = undefined
      if (routes.get(id)?.some((entry) => entry.handle)) return
      routes.delete(id)
      if (!routes.size) trim(eagerListeners)
    },
    dispose() {
      trim(0)
      routesByDocument.delete(doc)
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
  const contacts = new Map<number, Recipient & { onLoss: (event: Event) => void }>()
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
  const routes = routesByDocument.get(doc) ?? createRoutes(doc, view)
  routesByDocument.set(doc, routes)
  const order = routes.register()
  let session: Recipient | undefined
  let processing = 0
  function handle(event: Event) {
    const e = event as PointerEvent
    if (e.type === 'pointercancel') lost(e.pointerId, 'pointercancel')
    else pointer(e, e.type === 'pointerup' ? 'up' : 'move')
  }
  function onInterrupt(e: Event) {
    if (e.type === 'keydown') {
      if ((e as KeyboardEvent).key === 'Escape') cancel('escape')
    } else if (e.type === 'visibilitychange') {
      if (doc.hidden) cancel('hidden')
    } else cancel(e.type)
  }
  function watch() {
    if (session || signal.aborted) return
    session = { order, handle: onInterrupt }
    routes.add('session', session)
  }
  function unwatch() {
    if (session) routes.remove('session', session)
    session = undefined
  }
  // Nested input may still create a double-tap deadline when the queue drains.
  function retireIfIdle() {
    if (!processing && !contacts.size && timer === undefined) unwatch()
  }
  routes.count++
  function position(e: MouseEvent) {
    const rect = options.local ? readBounds() : undefined
    return { x: e.clientX - (rect?.x ?? 0), y: e.clientY - (rect?.y ?? 0) }
  }
  function release(id: number) {
    const contact = contacts.get(id)
    if (!contact) return
    contacts.delete(id)
    element.removeEventListener('lostpointercapture', contact.onLoss)
    routes.remove(id, contact)
    if (element.hasPointerCapture(id)) element.releasePointerCapture(id)
    if (!contacts.size) {
      box = undefined
      retireIfIdle()
    }
  }
  function clear() {
    unwatch()
    view?.clearTimeout(timer)
    timer = undefined
    for (const id of contacts.keys()) release(id)
  }
  function run(action: () => void) {
    processing++
    try {
      watch()
      action()
      view?.clearTimeout(timer)
      timer = undefined
      const time = model.nextDeadline()
      if (!signal.aborted && time !== undefined)
        timer = view?.setTimeout(
          () => run(() => model.advance(clock())),
          Math.max(0, time - clock()),
        )
    } catch (error) {
      clear()
      throw error
    } finally {
      processing--
      retireIfIdle()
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
    routes.count--
    if (routes.count === 0) routes.dispose()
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
      watch()
      // Install on the press so a new press cannot see a capture loss
      // already being delivered to another binding of the same element.
      const onLoss = (event: Event) => {
        if (event.target === element && (event as PointerEvent).pointerId === id)
          lost(id, 'lostcapture')
      }
      const contact = { order, handle, onLoss }
      element.addEventListener('lostpointercapture', onLoss)
      contacts.set(id, contact)
      routes.add(id, contact)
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
