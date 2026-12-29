import { type DragController, drag, type WebDragOptions } from 'better-drag'
import {
  type ObjectDirective,
  onBeforeUnmount,
  onMounted,
  type Ref,
  shallowRef,
  toRaw,
  unref,
  watch,
} from 'vue'

export type DragOptionsSource =
  WebDragOptions | Readonly<Ref<WebDragOptions>> | (() => WebDragOptions)

// Vue exposes the same proxy before and after a nested edit. Keep value options
// independent from that proxy, but never copy a controller, plugin or DOM node.
function snapshot(options: WebDragOptions): WebDragOptions {
  const copy = { ...options }
  for (const key of [
    'position',
    'bounds',
    'threshold',
    'sensitivity',
    'inertia',
    'bounce',
    'keyboard',
  ] as const) {
    const value = copy[key]
    if (typeof value === 'object') Object.assign(copy, { [key]: { ...value } })
  }
  if (copy.handoff) copy.handoff = { ...copy.handoff, target: toRaw(copy.handoff.target) }
  if (typeof copy.snap === 'object') {
    const snap = { ...copy.snap }
    if (typeof snap.grid === 'object') snap.grid = { ...snap.grid }
    if (snap.points) snap.points = snap.points.map((point) => ({ ...point }))
    copy.snap = snap
  }
  return copy
}

// Compare only the data records copied above. In particular, resending an equal
// position can cancel a drag and resending snap can retarget a running spring.
function equalValue(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a)) {
    return (
      Array.isArray(b) && a.length === b.length && a.every((point, i) => equalValue(point, b[i]))
    )
  }
  const keys = Object.keys(a)
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => {
      if (!Object.hasOwn(b, key)) return false
      const old = Reflect.get(a, key)
      const next = Reflect.get(b, key)
      return key === 'grid' || key === 'points' ? equalValue(old, next) : old === next
    })
  )
}

function bind(element: HTMLElement, options: WebDragOptions) {
  let previous = snapshot(options)
  const controller = drag(element, previous)
  function update(value: WebDragOptions) {
    const next = snapshot(value)
    const patch: WebDragOptions = {}
    for (const key of new Set([...Object.keys(previous), ...Object.keys(next)]) as Set<
      keyof WebDragOptions
    >) {
      if (previous[key] === next[key]) continue
      if (key !== 'root' && key !== 'plugins' && equalValue(previous[key], next[key])) continue
      Object.assign(patch, { [key]: next[key] })
    }
    if (Object.keys(patch).length) controller.updateOptions(patch)
    previous = next
  }
  return { controller, update }
}

/**
 * Mount a custom gesture binding after render. Clean up before changing targets
 * and on unmount. Reading reactive state in setup does not rebind the element.
 */
export function useDragEffect(
  target: Readonly<Ref<HTMLElement | null | undefined>>,
  setup: (element: HTMLElement) => () => void,
): void {
  onMounted(() => {
    watch(
      target,
      (element, _, onCleanup) => {
        if (element) onCleanup(setup(element))
      },
      { immediate: true, flush: 'post' },
    )
  })
}

/** Attach in setup. The shallow ref changes only when the target attaches or detaches. */
export function useDrag(
  target: Readonly<Ref<HTMLElement | null | undefined>>,
  options: DragOptionsSource = {},
): Readonly<Ref<DragController | null>> {
  const current = shallowRef<DragController | null>(null)
  onMounted(() => {
    let binding: ReturnType<typeof bind> | undefined
    watch(
      () => [target.value, typeof options === 'function' ? options() : unref(options)] as const,
      ([element, value]) => {
        if (binding && binding.controller.element === element) return binding.update(value)
        binding?.controller.destroy()
        binding = element ? bind(element, value) : undefined
        current.value = binding?.controller ?? null
      },
      { immediate: true, flush: 'post', deep: true },
    )
  })
  onBeforeUnmount(() => {
    current.value?.destroy()
    current.value = null
  })
  return current
}

const directives = new WeakMap<HTMLElement, ReturnType<typeof bind>>()

/** Apply v-drag to a native HTML element, with or without WebDragOptions. */
export const vDrag: ObjectDirective<HTMLElement, WebDragOptions | undefined> = {
  deep: true,
  mounted(element, { value }) {
    directives.set(element, bind(element, value ?? {}))
  },
  updated(element, { value }) {
    directives.get(element)?.update(value ?? {})
  },
  beforeUnmount(element) {
    directives.get(element)?.controller.destroy()
    directives.delete(element)
  },
}
