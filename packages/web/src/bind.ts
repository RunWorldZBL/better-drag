import type { DragInput, DragOptions, Point } from '../../core/src/index.ts'
import { createBoundSession } from '../../core/src/session.ts'
import { disposeAll } from './dispose.ts'
import { connectHandoff } from './handoff.ts'
import { presentation } from './presentation.ts'
import type { DragController, DragPlugin, WebDragOptions } from './types.ts'

const claimed = new WeakSet<Event>()
const arrows: Record<string, Point> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowRight: { x: 1, y: 0 },
  ArrowDown: { x: 0, y: 1 },
}

/** Bind an element to pointer and keyboard input. No global browser access during import. */
export function bind(element: HTMLElement, initial: WebDragOptions = {}): DragController {
  const doc = element.ownerDocument
  const win = doc.defaultView
  if (!win) throw new Error('The drag target requires a document with a window')
  const view = win
  const host = presentation(element, view)
  let options = { ...initial }
  let disposed = false
  const motion = view.matchMedia('(prefers-reduced-motion: reduce)')
  const plugins = new Map<string, () => void>()
  const lifecycle = new view.AbortController()
  const base = { signal: lifecycle.signal }
  let frame: number | undefined
  let tracking: AbortController | undefined
  let interrupt: AbortController | undefined
  let removed: MutationObserver | undefined
  let current: DragInput | undefined
  let captured: number | undefined
  let suppressClick = false
  function coreOptions(patch: Partial<WebDragOptions>, pos: Point): DragOptions {
    const {
      bounds: _bounds,
      mode: _mode,
      handle: _handle,
      ignore: _ignore,
      touchAction: _touchAction,
      keyboard: _keyboard,
      secondPointer: _secondPointer,
      onTakeover: _onTakeover,
      handoff: _handoff,
      mapInput: _mapInput,
      plugins: _plugins,
      live: _live,
      root: _root,
      ...rest
    } = patch
    const resolved = host.bounds(options, pos)
    const result: DragOptions = { ...rest, reducedMotion: options.reducedMotion ?? motion.matches }
    if (resolved || 'bounds' in patch) Object.assign(result, { bounds: resolved })
    return result
  }
  const session = createBoundSession(
    coreOptions(options, options.position ?? { x: 0, y: 0 }),
    (reason) => handoff.prepareCancel(reason),
  )
  const handoff = connectHandoff(session, () => options.handoff)
  let resize: ResizeObserver | undefined
  function watchBounds() {
    resize?.disconnect()
    if (options.bounds === 'parent' || typeof options.bounds === 'function') {
      resize ??= new view.ResizeObserver(refresh)
      resize.observe(element)
      if (element.parentElement) resize.observe(element.parentElement)
    }
  }
  function tick(time: number) {
    frame = undefined
    if (!disposed && !session.paused && session.tick(time)) animate()
  }
  function animate() {
    if (!disposed && frame === undefined && !session.paused && session.animating)
      frame = view.requestAnimationFrame(tick)
  }
  function stopFrame() {
    if (frame !== undefined) view.cancelAnimationFrame(frame)
    frame = undefined
  }
  function finish() {
    tracking?.abort()
    tracking = undefined
    current = undefined
    if (captured !== undefined && element.hasPointerCapture(captured))
      element.releasePointerCapture(captured)
    captured = undefined
  }
  function cancel(reason = 'cancel') {
    finish()
    stopFrame()
    session.cancel(reason)
  }
  function unwatch() {
    interrupt?.abort()
    interrupt = undefined
    removed?.disconnect()
    removed = undefined
  }
  // Contact capture ends on release. Interruptions still apply while moving after release.
  function watchSession() {
    unwatch()
    if (disposed) return
    interrupt = new view.AbortController()
    const active = { capture: true, signal: interrupt.signal }
    view.addEventListener(
      'blur',
      (event) => {
        if (event.target === view) cancel('blur')
      },
      active,
    )
    view.addEventListener('pagehide', () => cancel('pagehide'), active)
    doc.addEventListener(
      'visibilitychange',
      () => {
        if (doc.hidden) cancel('hidden')
      },
      active,
    )
    view.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape') {
          event.preventDefault()
          cancel('escape')
        }
      },
      active,
    )
    removed = new view.MutationObserver(() => {
      if (!element.isConnected) cancel('detached')
    })
    removed.observe(doc, { childList: true, subtree: true })
  }
  function start(input: DragInput) {
    if (disposed || current || !session.enabled || session.paused) return false
    refresh()
    if (!session.down(input)) return false
    stopFrame()
    current = input
    tracking = new view.AbortController()
    const active = { capture: true, signal: tracking.signal }
    if (input.pointerType === 'keyboard') {
      view.addEventListener(
        'keyup',
        (event) => {
          if (arrows[event.key] && current) {
            end({ ...current, time: event.timeStamp })
          }
        },
        active,
      )
      element.addEventListener('blur', () => cancel('blur'), active)
    } else {
      view.addEventListener('pointermove', pointerMove, active)
      view.addEventListener('pointerup', pointerUp, active)
      view.addEventListener(
        'pointercancel',
        (event) => {
          if (event.pointerId === current?.id) cancel('pointercancel')
        },
        active,
      )
      element.addEventListener(
        'lostpointercapture',
        (event) => {
          if (event.target === element && event.pointerId === captured) cancel('lostcapture')
        },
        active,
      )
    }
    return true
  }
  function end(input: DragInput) {
    finish()
    session.up(input)
    animate()
  }
  function read(event: PointerEvent): DragInput {
    const input: DragInput = {
      x: event.clientX,
      y: event.clientY,
      time: event.timeStamp,
      id: event.pointerId,
      pointerType:
        event.pointerType === 'touch' || event.pointerType === 'pen' ? event.pointerType : 'mouse',
      pressure: event.pressure,
    }
    return options.mapInput?.(input, event) ?? input
  }
  function pointerDown(event: PointerEvent) {
    if (
      event.button !== 0 ||
      claimed.has(event) ||
      !session.enabled ||
      session.paused ||
      event.defaultPrevented
    )
      return
    if (
      options.handle &&
      !(typeof options.handle === 'function'
        ? options.handle(event)
        : event.target instanceof view.Element &&
          element.contains(event.target.closest(options.handle)))
    )
      return
    if (
      options.ignore &&
      event.target instanceof view.Element &&
      element.contains(event.target.closest(options.ignore))
    )
      return
    const input = read(event)
    if (current) {
      claimed.add(event)
      if (
        current.id !== input.id &&
        current.pointerType === 'touch' &&
        input.pointerType === 'touch'
      ) {
        if (options.secondPointer === 'cancel') cancel('second-pointer')
        if (options.secondPointer === 'takeover') {
          const previous = current
          const pos = session.position
          const behavior = options.cancelBehavior ?? 'restore'
          session.updateOptions({ cancelBehavior: 'keep' })
          cancel('takeover')
          session.updateOptions({ cancelBehavior: behavior })
          options.onTakeover?.([previous, input], pos)
        }
      }
      return
    }
    suppressClick = false
    if (start(input)) claimed.add(event)
  }
  function pointerMove(event: PointerEvent) {
    if (current?.id !== event.pointerId) return
    current = read(event)
    if (session.move(current) && current) {
      if (event.cancelable) event.preventDefault()
      if (captured === undefined) {
        try {
          element.setPointerCapture(event.pointerId)
          captured = event.pointerId
        } catch {
          /* detached targets and synthetic events may have no capture */
        }
      }
    }
  }
  function pointerUp(event: PointerEvent) {
    if (current?.id === event.pointerId) end(read(event))
  }
  function keyDown(event: KeyboardEvent) {
    const vector = arrows[event.key]
    if (
      !vector ||
      options.keyboard === false ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.target !== element ||
      event.defaultPrevented
    )
      return
    if (!current && !start({ x: 0, y: 0, time: event.timeStamp, pointerType: 'keyboard' })) return
    if (current?.pointerType !== 'keyboard') return
    event.preventDefault()
    const keys = typeof options.keyboard === 'object' ? options.keyboard : {}
    const step = event.shiftKey ? (keys.accelerated ?? 50) : (keys.step ?? 10)
    current = {
      ...current,
      time: event.timeStamp,
      x: current.x + step * vector.x,
      y: current.y + step * vector.y,
    }
    session.move(current)
  }
  function sync() {
    if (!disposed) host.sync(options, session.enabled, session.position)
  }
  function refresh() {
    if (disposed) return
    if (typeof options.bounds === 'function' || options.bounds === 'parent') {
      const bounds = host.bounds(options, session.position)
      if (bounds) session.updateOptions({ bounds })
    }
  }
  function use(plugin: DragPlugin) {
    if (disposed || plugins.has(plugin.name)) return () => {}
    let remove: ReturnType<DragPlugin['install']>
    const uninstall = () => {
      if (plugins.get(plugin.name) !== uninstall) return
      plugins.delete(plugin.name)
      remove?.()
    }
    plugins.set(plugin.name, uninstall)
    try {
      remove = plugin.install(controller)
      if (disposed) remove?.()
    } catch (error) {
      plugins.delete(plugin.name)
      throw error
    }
    return uninstall
  }
  const controller: DragController = {
    element,
    session,
    get position() {
      return session.position
    },
    get phase() {
      return session.phase
    },
    get active() {
      return session.active
    },
    get animating() {
      return session.animating
    },
    get enabled() {
      return session.enabled
    },
    get paused() {
      return session.paused
    },
    on: session.on,
    use,
    refresh,
    cancel,
    enable() {
      session.enable()
      sync()
    },
    disable() {
      finish()
      stopFrame()
      session.disable()
      sync()
    },
    pause() {
      session.pause()
      stopFrame()
    },
    resume() {
      session.resume()
      animate()
    },
    moveTo: session.moveTo,
    moveBy: session.moveBy,
    reset() {
      finish()
      stopFrame()
      session.reset()
    },
    updateOptions(patch) {
      if (disposed) return
      const before = options
      const next = { ...options, ...patch }
      options = next
      try {
        session.updateOptions(coreOptions(patch, session.position))
      } catch (error) {
        if (options === next) options = before
        throw error
      }
      if (disposed) return
      const old = before.handoff
      const current = options.handoff
      if (
        'handoff' in patch &&
        old &&
        (!current ||
          old.target !== current.target ||
          old.axis !== current.axis ||
          old.mode !== current.mode)
      )
        handoff.disconnect()
      if ('bounds' in patch) watchBounds()
      sync()
    },
    destroy() {
      if (disposed) return
      disposed = true
      finish()
      stopFrame()
      resize?.disconnect()
      unwatch()
      lifecycle.abort()
      disposeAll([
        handoff.disconnect,
        session.destroy,
        host.destroy,
        ...[...plugins.values()].reverse(),
      ])
    },
  }
  session.on('down', watchSession)
  session.on('tap', unwatch)
  session.on('settled', unwatch)
  session.on('release', () => queueMicrotask(animate))
  session.on('dragStart', (e) => {
    if (e.pointerType !== 'keyboard') suppressClick = true
  })
  session.on('cancel', () => {
    unwatch()
    finish()
    stopFrame()
  })
  session.on('change', (e) => {
    if (!disposed && (!options.mode || options.mode === 'auto')) host.draw(e.position)
  })
  element.addEventListener('pointerdown', pointerDown, base)
  element.addEventListener('keydown', keyDown, base)
  element.addEventListener(
    'dragstart',
    (event) => {
      if (current) event.preventDefault()
    },
    base,
  )
  element.addEventListener(
    'click',
    (event) => {
      if (suppressClick && event.detail > 0) {
        event.preventDefault()
        event.stopImmediatePropagation()
        suppressClick = false
      }
    },
    { ...base, capture: true },
  )
  motion.addEventListener(
    'change',
    () => {
      if (options.reducedMotion === undefined)
        session.updateOptions({ reducedMotion: motion.matches })
    },
    base,
  )
  sync()
  watchBounds()
  try {
    for (const plugin of [...(options.plugins ?? [])].sort(
      (a, b) => (b.priority ?? 0) - (a.priority ?? 0),
    ))
      use(plugin)
  } catch (error) {
    controller.destroy()
    throw error
  }
  return controller
}
