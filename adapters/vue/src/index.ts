import { type DragController, drag, type WebDragOptions } from 'better-drag'
import {
  type ObjectDirective,
  onBeforeUnmount,
  onMounted,
  type Ref,
  shallowRef,
  unref,
  watch,
} from 'vue'

export type DragOptionsSource =
  WebDragOptions | Readonly<Ref<WebDragOptions>> | (() => WebDragOptions)

// Preserve the old coordinates and limits when a reactive object is edited in place.
function snapshot(options: WebDragOptions): WebDragOptions {
  const copy = { ...options }
  if (copy.position) copy.position = { ...copy.position }
  if (typeof copy.bounds === 'object') copy.bounds = { ...copy.bounds }
  return copy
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
      // Reapplying an unchanged position would interrupt an active drag.
      if (
        key === 'position' &&
        previous.position?.x === next.position?.x &&
        previous.position?.y === next.position?.y
      )
        continue
      Object.assign(patch, { [key]: next[key] })
    }
    if (Object.keys(patch).length) controller.updateOptions(patch)
    previous = next
  }
  return { controller, update }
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
