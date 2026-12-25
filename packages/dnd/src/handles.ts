import type { Entry } from './entry.ts'
import { rows } from './entry.ts'

export function targets(row: HTMLElement, selector?: string) {
  return !selector || row.matches(selector) ? [row] : row.querySelectorAll<HTMLElement>(selector)
}

function override(node: HTMLElement, property: string, value: string) {
  const previous = node.style.getPropertyValue(property)
  const priority = node.style.getPropertyPriority(property)
  node.style.setProperty(property, value)
  return ({ style }: HTMLElement) => {
    if (style.getPropertyValue(property) === value && !style.getPropertyPriority(property))
      style.setProperty(property, previous, priority)
  }
}

type Role = 'default' | 'touch' | 'both'
type Owner = { role: Role; release: () => void; restore: (el: HTMLElement) => void }
const owners = new WeakMap<HTMLElement, Owner>()

/** Do not bake the active binding's temporary overrides into copied content. */
export function cleanCopy(source: HTMLElement, copy: HTMLElement, custom = false) {
  function restore(origin: HTMLElement, target: HTMLElement) {
    const owner = owners.get(origin)
    if (!owner || origin.localName !== target.localName) return
    // A custom factory can create unrelated markup. Only remove focus metadata
    // when the corresponding override was actually copied onto this element.
    if (
      !custom ||
      (owner.role === 'touch' ? target.style.touchAction : target.style.userSelect === 'none')
    )
      owner.restore(target)
  }
  restore(source, copy)
  const descendants = source.querySelectorAll<HTMLElement>('*')
  copy.querySelectorAll<HTMLElement>('*').forEach((child, index) => {
    const item = descendants[index]
    if (item) restore(item, child)
  })
}

/** Restore original inline properties when an item moves to another list or unmounts. */
export function prepare(entry: Entry) {
  const { opts, el } = entry
  const owned = new Map<HTMLElement, Owner>()
  const selector = opts.touchHandle || opts.handle
  function refresh() {
    const handles = new Map<HTMLElement, Role>()
    for (const row of rows(entry)) {
      if (opts.canDrag?.(row) === false) continue
      for (const node of targets(row, opts.handle))
        handles.set(node, selector === opts.handle ? 'both' : 'default')
      if (selector !== opts.handle)
        for (const node of targets(row, selector))
          handles.set(node, handles.has(node) ? 'both' : 'touch')
    }
    for (const [node, owner] of owned) if (handles.get(node) !== owner.role) owner.release()
    for (const [node, role] of handles) {
      if (owned.has(node)) continue
      owners.get(node)?.release()
      const addTabStop = role !== 'touch' && node.tabIndex < 0 && !node.hasAttribute('tabindex')
      const action = opts.touchAxis === 'x' ? 'pan-y' : opts.touchAxis === 'y' ? 'pan-x' : 'none'
      const restoreTouch = role !== 'default' ? override(node, 'touch-action', action) : undefined
      const restoreSelect = role !== 'touch' ? override(node, 'user-select', 'none') : undefined
      if (addTabStop) node.tabIndex = 0
      const restore = (target: HTMLElement) => {
        restoreTouch?.(target)
        restoreSelect?.(target)
        if (addTabStop && target.getAttribute('tabindex') === '0')
          target.removeAttribute('tabindex')
      }
      const release = () => {
        restore(node)
        owned.delete(node)
        owners.delete(node)
      }
      const owner = { role, release, restore }
      owners.set(node, owner)
      owned.set(node, owner)
    }
  }
  refresh()
  const observer = new MutationObserver(() => {
    refresh()
    // Do not respond to style or focus attributes written by this refresh.
    observer.takeRecords()
  })
  const dynamic = Boolean(opts.handle || selector || opts.items || opts.canDrag)
  observer.observe(el, { childList: true, attributes: dynamic, subtree: dynamic })
  return () => {
    observer.disconnect()
    for (const owner of owned.values()) owner.release()
  }
}
