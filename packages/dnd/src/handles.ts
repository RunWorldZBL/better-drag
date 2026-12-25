import type { Entry } from './entry.ts'
import { rows } from './entry.ts'

const owners = new WeakMap<
  HTMLElement,
  { release: () => void; restore: (el: HTMLElement) => void }
>()

/** Do not bake the active binding's temporary overrides into copied content. */
export function cleanCopy(source: HTMLElement, copy: HTMLElement) {
  owners.get(source)?.restore(copy)
  const descendants = source.querySelectorAll<HTMLElement>('*')
  copy.querySelectorAll<HTMLElement>('*').forEach((child, index) => {
    const item = descendants[index]
    if (item) owners.get(item)?.restore(child)
  })
}

/** Restore original inline properties when an item moves to another list or unmounts. */
export function prepare(entry: Entry) {
  const { opts, el } = entry
  const owned = new Map<HTMLElement, () => void>()
  function refresh() {
    const handles = new Set<HTMLElement>()
    for (const row of rows(entry)) {
      if (opts.canDrag?.(row) === false) continue
      if (!opts.handle || row.matches(opts.handle)) handles.add(row)
      else for (const child of row.querySelectorAll<HTMLElement>(opts.handle)) handles.add(child)
    }
    for (const [node, restore] of owned) if (!handles.has(node)) restore()
    for (const node of handles) {
      if (owned.has(node)) continue
      owners.get(node)?.release()
      const touch = node.style.touchAction
      const select = node.style.userSelect
      const focusable = node.tabIndex >= 0 || node.hasAttribute('tabindex')
      const action = opts.touchAxis === 'x' ? 'pan-y' : opts.touchAxis === 'y' ? 'pan-x' : 'none'
      node.style.touchAction = action
      node.style.userSelect = 'none'
      if (!focusable) node.tabIndex = 0
      const restore = (target: HTMLElement) => {
        if (target.style.touchAction === action) target.style.touchAction = touch
        if (target.style.userSelect === 'none') target.style.userSelect = select
        if (!focusable && target.tabIndex === 0) target.removeAttribute('tabindex')
      }
      const release = () => {
        restore(node)
        owned.delete(node)
        owners.delete(node)
      }
      owners.set(node, { release, restore })
      owned.set(node, release)
    }
  }
  refresh()
  const observer = new MutationObserver(refresh)
  observer.observe(el, { childList: true, subtree: Boolean(opts.handle) })
  return () => {
    observer.disconnect()
    for (const restore of owned.values()) restore()
  }
}
