import { type Entry, rows, type Scope } from './entry.ts'
import { prepare, targets } from './handles.ts'
import { Session } from './session.ts'
import type { Binding, DraggableOptions, SortableOptions, ZoneOptions } from './types.ts'

const documents = new WeakMap<Document, Scope>()

function attach(entry: Entry): Binding<SortableOptions> {
  const { el, kind } = entry
  const doc = el.ownerDocument
  const scope: Scope = documents.get(doc) ?? { zones: new Set() }
  documents.set(doc, scope)
  let restore: (() => void) | undefined
  let alive = true
  let bound = false
  function cancel(reason: 'cancel' | 'disabled' | 'destroy' = 'cancel') {
    const session = scope.active
    if (session && (session.source === entry || session.target === entry)) session.cancel(reason)
  }
  function press(event: PointerEvent | KeyboardEvent) {
    if (scope.active || event.defaultPrevented) return
    if ('button' in event && (event.button !== 0 || !event.isPrimary)) return
    if ('key' in event && (event.repeat || ![' ', 'Enter'].includes(event.key))) return
    const path = event.composedPath()
    const children = rows(entry)
    const item = children.find((row) => path.includes(row))
    if (!item) return
    const { handle, touchHandle } = entry.opts
    if (touchHandle && 'pointerType' in event && event.pointerType === 'touch') {
      // Resolve selectors (including :scope) relative to the same item as touch-action.
      if (![...targets(item, touchHandle)].some((node) => path.includes(node))) return
    } else {
      const handles = path
        .slice(0, path.indexOf(item) + 1)
        .filter((node): node is HTMLElement => 'matches' in node)
      if (
        handle
          ? !handles.some((node) => node.matches(handle))
          : handles.some((node) =>
              node.matches('input, select, textarea, [contenteditable=true], a[href]'),
            )
      )
        return
    }
    const session = new Session(entry, item, event, scope, children)
    scope.active = session
    session.listen()
  }
  function bind() {
    if (!alive || bound || entry.opts.disabled) return
    if (kind !== 'zone') restore = prepare(entry)
    bound = true
    if (kind !== 'source') scope.zones.add(entry)
    if (kind !== 'zone') {
      el.addEventListener('pointerdown', press)
      el.addEventListener('keydown', press)
    }
  }
  function release(reason: 'disabled' | 'destroy' | 'cancel') {
    if (!bound) return
    bound = false
    scope.zones.delete(entry)
    el.removeEventListener('pointerdown', press)
    el.removeEventListener('keydown', press)
    restore?.()
    restore = undefined
    cancel(reason)
  }
  bind()
  return {
    update(options) {
      const disabled = entry.opts.disabled
      release('cancel')
      entry.opts = { ...entry.opts, ...options }
      if (!disabled || options.disabled === false) bind()
    },
    enable() {
      entry.opts.disabled = false
      bind()
    },
    disable() {
      entry.opts.disabled = true
      release('disabled')
    },
    cancel: () => cancel(),
    destroy() {
      alive = false
      release('destroy')
    },
  }
}

/** Bind sortable direct children. Matching groups may transfer across containers. */
export function sortable(
  container: HTMLElement,
  options: SortableOptions = {},
): Binding<SortableOptions> {
  return attach({ kind: 'list', el: container, opts: { ...options } })
}

/** Register a standalone item. The receiving zone decides what to do with it. */
export function draggable(
  item: HTMLElement,
  options: DraggableOptions = {},
): Binding<DraggableOptions> {
  return attach({ kind: 'source', el: item, opts: { ...options } })
}

/** Register a drop target without automatically changing its content. */
export function dropZone(zone: HTMLElement, options: ZoneOptions = {}): Binding<ZoneOptions> {
  return attach({ kind: 'zone', el: zone, opts: { ...options } })
}
