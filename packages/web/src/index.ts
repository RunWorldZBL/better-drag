import { bind } from './bind.ts'
import { disposeAll } from './dispose.ts'
import type { DragController, DragGroup, WebDragOptions } from './types.ts'

export type * from './types.ts'

/** Bind one element, a selector, or a collection. Selectors and collections always return a group. */
export function drag(element: HTMLElement, options?: WebDragOptions): DragController
export function drag(elements: string | Iterable<HTMLElement>, options?: WebDragOptions): DragGroup
export function drag(
  elements: HTMLElement | string | Iterable<HTMLElement>,
  options: WebDragOptions = {},
): DragController | DragGroup {
  if (typeof elements !== 'string' && 'nodeType' in elements) return bind(elements, options)
  let settings = { ...options }
  const bindings = new Map<HTMLElement, DragController>()
  const effects = new Map<
    (binding: DragController) => () => void,
    Map<DragController, () => void>
  >()
  let observer: MutationObserver | undefined
  let disposed = false
  let order: DragController[] = []
  const fixed = typeof elements === 'string' ? undefined : [...new Set(elements)]
  function each(action: (controller: DragController) => void) {
    for (const entry of order) action(entry)
  }
  function apply(attach: (binding: DragController) => () => void) {
    if (disposed) return () => {}
    const disposers = new Map<DragController, () => void>()
    effects.set(attach, disposers)
    function detachAll() {
      if (!effects.delete(attach)) return
      const cleanups = [...disposers.values()]
      disposers.clear()
      disposeAll(cleanups)
    }
    try {
      each((entry) => disposers.set(entry, attach(entry)))
    } catch (error) {
      detachAll()
      throw error
    }
    return detachAll
  }
  function remove(binding: DragController) {
    // Destruction issues the final cancellation before dropping group subscriptions.
    bindings.delete(binding.element)
    for (const disposers of effects.values()) disposers.delete(binding)
    binding.destroy()
  }
  function refresh() {
    if (disposed) return
    const nodes = new Set(
      fixed ?? (settings.root ?? document).querySelectorAll<HTMLElement>(elements as string),
    )
    for (const [element, binding] of bindings) if (!nodes.has(element)) remove(binding)
    order = Array.from(nodes, (element) => {
      const matched = bindings.get(element)
      if (matched) return matched
      const instance = bind(element, settings)
      bindings.set(element, instance)
      for (const [attach, disposers] of effects) disposers.set(instance, attach(instance))
      if (!enabled) instance.disable()
      if (paused) instance.pause()
      return instance
    })
  }
  function listen() {
    observer?.disconnect()
    if (typeof elements === 'string' && settings.live && !disposed) {
      observer = new MutationObserver(refresh)
      observer.observe(settings.root ?? document, {
        subtree: true,
        childList: true,
        attributes: true,
      })
    }
  }
  let enabled = true
  let paused = false
  const group: DragGroup = {
    get instances() {
      return order.slice()
    },
    get length() {
      return order.length
    },
    at: (index) => order.at(index),
    enable() {
      enabled = true
      each((entry) => entry.enable())
    },
    disable() {
      enabled = paused = false
      each((entry) => entry.disable())
    },
    pause() {
      paused = true
      each((entry) => entry.pause())
    },
    resume() {
      paused = false
      each((entry) => entry.resume())
    },
    reset() {
      each((entry) => entry.reset())
    },
    cancel(reason) {
      each((entry) => entry.cancel(reason))
    },
    moveBy(delta) {
      each((entry) => entry.moveBy(delta))
    },
    moveTo(point) {
      each((entry) => entry.moveTo(point))
    },
    updateOptions(patch) {
      if (disposed) return
      each((entry) => entry.updateOptions(patch))
      settings = { ...settings, ...patch }
      if ('root' in patch || 'live' in patch) {
        listen()
        refresh()
      }
    },
    refresh() {
      refresh()
      each((entry) => entry.refresh())
    },
    on: (type, handler) => apply((entry) => entry.on(type, handler)),
    use: (plugin) => apply((entry) => entry.use(plugin)),
    destroy() {
      if (disposed) return
      disposed = true
      observer?.disconnect()
      const cleanups = [...bindings.values()].map((binding) => () => remove(binding))
      order = []
      effects.clear()
      disposeAll(cleanups)
    },
  }
  try {
    refresh()
    listen()
  } catch (e) {
    group.destroy()
    throw e
  }
  return group
}
