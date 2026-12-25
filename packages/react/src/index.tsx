import { type HTMLAttributes, type RefCallback, useLayoutEffect, useMemo, useRef } from 'react'
import { type DragController, drag, type WebDragOptions } from '../../web/src/index.ts'

export interface DragBinding<T extends HTMLElement = HTMLElement> {
  /** Attach to a single element. Unmount automatically destroys the binding. */
  readonly ref: RefCallback<T>
  /** Read in an effect or handler. Null until mounted. */
  readonly current: DragController | null
}

function changes(previous: WebDragOptions, options: WebDragOptions): Partial<WebDragOptions> {
  const patch: Partial<WebDragOptions> = {}
  for (const key of new Set([...Object.keys(previous), ...Object.keys(options)]) as Set<
    keyof WebDragOptions
  >) {
    if (previous[key] === options[key]) continue
    if (
      key === 'position' &&
      previous.position?.x === options.position?.x &&
      previous.position?.y === options.position?.y
    )
      continue
    Object.assign(patch, { [key]: options[key] })
  }
  return patch
}

/** Stable callback ref. No component state is updated on pointer movement. */
export function useDrag<T extends HTMLElement = HTMLElement>(
  options: WebDragOptions = {},
): DragBinding<T> {
  const previous = useRef(options)
  const current = useRef<DragController | null>(null)
  const binding = useMemo<DragBinding<T>>(
    () => ({
      ref(element) {
        current.current?.destroy()
        current.current = element ? drag(element, previous.current) : null
      },
      get current() {
        return current.current
      },
    }),
    [],
  )
  useLayoutEffect(() => {
    const patch = changes(previous.current, options)
    previous.current = options
    if (Object.keys(patch).length) current.current?.updateOptions(patch)
  })
  return binding
}

export interface DraggableProps extends HTMLAttributes<HTMLDivElement> {
  /** Pass web options here. All other props are forwarded to the div. */
  options?: WebDragOptions
}
/** An unstyled div. Use useDrag to attach to your own markup. */
export function Draggable({ options, ...props }: DraggableProps) {
  const binding = useDrag<HTMLDivElement>(options)
  return <div {...props} ref={binding.ref} />
}
