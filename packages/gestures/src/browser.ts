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

// Each press and interruptible session gets its own token, even when the
// pointer ID and the binding are the same. An old token is never revived.
interface Scope {
  order: number
  notify: (e: Event) => void
  ending: Event[]
  stop: (reason?: string, destroy?: boolean) => void
  has: (id: number) => boolean
  lost: (id: number, reason: string) => void
}
interface Recipient {
  order: number
  active:
    | {
        scope: Scope
        handle: (event: Event) => void
        onLoss: (event: Event) => void
      }
    | undefined
}

function mark(scope: Scope, event: Event) {
  scope.ending = scope.ending.filter((e) => e.eventPhase)
  scope.ending.push(event)
}
const interruptTypes = ['blur', 'pagehide', 'keydown']
const visibility = 'visibilitychange'
// WindowProxy identity survives iframe navigation, but its listeners do not.
const routesByDocument = new WeakMap<Document, ReturnType<typeof createRoutes>>()

// Keep a small, fixed number of native registration positions for ordinary nested
// layouts. Later bindings share the last position and fan out only while overlapping.
const eagerListeners = 4

function createRoutes(doc: Document, view: Window & typeof globalThis) {
  const routes = new Map<number, Map<number, Recipient>>()
  const snapshots = new Map<number, Recipient[]>()
  // A binding can accept several contacts in quick succession. Sort a route
  // only when an event first needs it, then reuse it until membership changes.
  function snapshot(id: number) {
    const cached = snapshots.get(id)
    if (cached) return cached
    const group = routes.get(id)
    if (!group) return
    const route: Recipient[] = []
    for (const entry of [...group.values()].sort((a, b) => a.order - b.order)) {
      const position = Math.min(entry.order, eagerListeners - 1)
      route[Math.max(position, route.length)] = entry
    }
    snapshots.set(id, route)
    return route
  }
  const pending = new WeakMap<Event, Recipient[]>()
  let presses = 0
  let capacity = 0
  const shared = new view.AbortController()
  let extra: AbortController | undefined
  let next = 0
  // Interruptions are delivered by native listeners on active sessions.
  // Record the previous generation before any cancellation callbacks run.
  const active = new Set<Scope>()
  function prepare(event: Event) {
    if (event.type === 'keydown' && (event as KeyboardEvent).key !== 'Escape') return
    for (const scope of active) mark(scope, event)
  }
  for (const type of interruptTypes) view.addEventListener(type, prepare, { signal: shared.signal })
  // The document is an event target. Only entries active in its capture
  // phase may receive the notification, in binding order at the target.
  doc.addEventListener(
    visibility,
    (e) => {
      if (!doc.hidden) return
      prepare(e)
      for (const entry of [...active].sort((a, b) => a.order - b.order))
        doc.addEventListener(visibility, entry.notify)
    },
    { capture: true, signal: shared.signal },
  )
  // The browser dispatches a separate callback per occupied position, with
  // its own microtask checkpoint, exception and propagation rules.
  function grow(size: number) {
    while (capacity < size) {
      const index = capacity++
      const dispatch = (event: Event) => {
        if (index === 0) {
          const route = snapshot((event as PointerEvent).pointerId)
          if (route) {
            pending.set(event, route)
            if (event.type !== 'pointermove') {
              for (const receiver of route) if (receiver?.active) mark(receiver.active.scope, event)
            }
          } else pending.delete(event)
        }
        pending.get(event)?.[index]?.active?.handle(event)
      }
      if (index >= eagerListeners && !extra) extra = new view.AbortController()
      const { signal } = extra ?? shared
      for (const type of ['pointermove', 'pointerup', 'pointercancel'])
        view.addEventListener(type, dispatch, { capture: true, signal })
    }
  }
  function trim() {
    extra?.abort()
    extra = undefined
    capacity = Math.min(eagerListeners, capacity)
  }
  return {
    count: 0,
    active,
    has: (id: number, order: number) => routes.get(id)?.has(order),
    register() {
      const order = next++
      if (order < eagerListeners) grow(order + 1)
      return order
    },
    add(id: number, contact: Recipient) {
      // Future events target the newest press at each native position.
      // An enclosing release still holds its own, earlier recipient.
      const group = routes.get(id) ?? new Map<number, Recipient>()
      group.set(contact.order, contact)
      presses++
      routes.set(id, group)
      snapshots.delete(id)
      grow(Math.min(next, group.size + eagerListeners - 1))
    },
    remove(id: number, contact: Recipient) {
      // An event already being delivered keeps its own snapshot.
      contact.active = undefined
      snapshots.delete(id)
      const group = routes.get(id)
      if (group?.get(contact.order) === contact) group.delete(contact.order)
      if (!group?.size) routes.delete(id)
      if (--presses === 0) trim()
    },
    dispose() {
      shared.abort()
      extra?.abort()
      routesByDocument.delete(doc)
    },
  }
}

/** Bind pointer and optional wheel recognition to an element. */
export function gestures(element: Element, options: WebGestureOptions = {}): GestureBinding {
  const doc = element.ownerDocument
  if (!doc.defaultView) throw new Error('Expected a document with a window')
  const view = doc.defaultView
  let dead = false
  const sessions = new Set<Scope>()
  let current = createScope()
  const routes = routesByDocument.get(doc) ?? createRoutes(doc, view)
  routesByDocument.set(doc, routes)
  const order = routes.register()
  routes.count++
  // Another binding may start a press while this binding is still waiting
  // for its native interruption callback. Keep the two recognizers separate.
  function closing(scope: Scope, id?: number, duplicate = false) {
    return scope.ending.some(
      (e) =>
        e.eventPhase &&
        (e.type !== visibility || !e.cancelBubble) &&
        ((!duplicate && e.type !== 'pointerup') || !('pointerId' in e) || e.pointerId === id),
    )
  }
  function input(id?: number) {
    if (closing(current, id)) current = createScope()
    return current
  }
  function stop(reason?: string, destroy = false, event?: Event) {
    let failure: { error: unknown } | undefined
    if (!sessions.size) return
    for (const scope of [...sessions]) {
      if (event && !scope.ending.includes(event)) continue
      try {
        scope.stop(reason, destroy)
      } catch (error) {
        failure ??= { error }
      }
    }
    if (failure) throw failure.error
  }
  function cancel(reason?: string) {
    stop(reason)
  }
  function destroy() {
    if (dead) return
    dead = true
    element.removeEventListener('pointerdown', down)
    element.removeEventListener('lostpointercapture', recordCaptureLoss, true)
    element.removeEventListener('wheel', wheel)
    for (const type of interruptTypes) doc.defaultView?.removeEventListener(type, onInterrupt)
    if (--routes.count === 0) routes.dispose()
    stop(undefined, true)
  }
  function onInterrupt(e: Event) {
    stop(e.type === 'keydown' ? 'escape' : e.type === visibility ? 'hidden' : e.type, false, e)
  }
  for (const type of interruptTypes) view.addEventListener(type, onInterrupt)
  function recordCaptureLoss(e: Event) {
    if (e.target === element)
      for (const scope of sessions) if (scope.has((e as PointerEvent).pointerId)) mark(scope, e)
  }
  function down(raw: Event) {
    const e = raw as PointerEvent
    const id = e.pointerId
    for (const scope of sessions) {
      if (!scope.has(id) || closing(scope, id, true)) continue
      if (routes.has(id, order)) return
      // A host stopped the previous end before this displaced press got
      // its turn. Retire only that press before accepting the ID again.
      scope.lost(id, 'cancelled')
    }
    if (!(options.accept?.(e) ?? e.button === 0) || dead) return
    input(id).pointer(e, 'down')
  }
  function wheel(raw: Event) {
    input().wheel(raw as WheelEvent)
  }
  element.addEventListener('lostpointercapture', recordCaptureLoss, true)
  element.addEventListener('pointerdown', down)
  if (options.recognizers?.some((r) => (typeof r === 'string' ? r : r.name) === 'wheel'))
    element.addEventListener('wheel', wheel, { passive: !options.preventWheel })
  return { cancel, destroy }

  function createScope() {
    const contacts = new Map<number, Recipient>()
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
    let processing = 0
    function handle(event: Event) {
      const e = event as PointerEvent
      if (e.type === 'pointercancel') lost(e.pointerId, 'pointercancel')
      else pointer(e, e.type === 'pointerup' ? 'up' : 'move')
    }
    function watch() {
      if (!dead && !sessions.has(scope)) {
        sessions.add(scope)
        routes.active.add(scope)
      }
    }
    function unwatch() {
      if (sessions.delete(scope) && !sessions.size) doc.removeEventListener(visibility, onInterrupt)
      scope.ending.length = 0
      routes.active.delete(scope)
    }
    // Nested input may still create a double-tap deadline when the queue drains.
    function retireIfIdle() {
      if (!processing && !contacts.size && timer === undefined) unwatch()
    }
    function position(e: MouseEvent) {
      const rect = options.local ? readBounds() : undefined
      return { x: e.clientX - (rect?.x ?? 0), y: e.clientY - (rect?.y ?? 0) }
    }
    function release(id: number) {
      const contact = contacts.get(id)
      if (!contact?.active) return
      contacts.delete(id)
      element.removeEventListener('lostpointercapture', contact.active.onLoss)
      element.removeEventListener('gotpointercapture', contact.active.onLoss)
      routes.remove(id, contact)
      if (!current.has(id) && element.hasPointerCapture(id)) element.releasePointerCapture(id)
      if (!contacts.size) {
        box = undefined
        retireIfIdle()
      }
    }
    function clear() {
      unwatch()
      view.clearTimeout(timer)
      timer = undefined
      for (const id of contacts.keys()) release(id)
    }
    function run(action: () => void) {
      processing++
      try {
        watch()
        action()
        view.clearTimeout(timer)
        timer = undefined
        const time = model.nextDeadline()
        if (!dead && time !== undefined)
          timer = view.setTimeout(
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
    function cancel(reason?: string, destroy = false) {
      clear()
      if (destroy) model.destroy()
      else model.cancel(reason)
    }
    function lost(id: number, reason: string) {
      if (!contacts.has(id)) return
      if (hasIndependent) release(id)
      else clear()
      run(() => interrupt(id, reason, clock()))
    }
    function pointer(e: PointerEvent, type: ContactInput['type']) {
      const id = e.pointerId
      const active = contacts.get(id)
      if (type === 'down') {
        if (active) return
        if (!contacts.size) {
          const rect = element.getBoundingClientRect()
          // A host measurement can also reenter the binding.
          if (dead || contacts.has(id)) return
          if (!contacts.size) box = rect
        }
        watch()
        // Install on the press so a new press cannot see a capture loss
        // already being delivered to another binding of the same element.
        // A scripted replacement may reuse a physical ID before its native
        // pointerup has finished releasing hardware capture.
        let native = e.isTrusted
        const onLoss = (event: Event) => {
          if (event.target !== element || (event as PointerEvent).pointerId !== id) return
          if (event.type === 'gotpointercapture') native = true
          else if (native || !event.isTrusted) lost(id, 'lostcapture')
        }
        if (!native) element.addEventListener('gotpointercapture', onLoss)
        const contact = { order, active: { scope, handle, onLoss } }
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
      run(() =>
        model.input({ type, id, time: clock(), ...position(e), pointerType: e.pointerType }),
      )
      if (type === 'up' && contacts.get(id) === active) release(id)
    }
    function wheel(e: WheelEvent) {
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
    }
    const scope = {
      ending: [] as Event[],
      get order() {
        return order
      },
      notify: onInterrupt,
      stop: cancel,
      lost,
      pointer,
      wheel,
      has: (id: number) => contacts.has(id),
    }
    return scope
  }
}
