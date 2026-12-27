import type { Session } from './session.ts'
import type { SortableOptions } from './types.ts'
export type Entry = {
  kind: 'list' | 'source' | 'zone'
  el: HTMLElement
  opts: SortableOptions
}
export type Scope = { zones: Set<Entry>; active?: Session }

// Each scan belongs to a single synchronous input. Match selectors on each
// direct child so :scope remains relative to that child, including selector lists.
export function rowReader(entry: Entry) {
  const children = entry.el.children
  const selector = entry.opts.items
  const items: HTMLElement[] = []
  let i = 0
  return (limit = Infinity) => {
    while (items.length < limit && i < children.length) {
      const child = children[i++]
      if (
        child &&
        'style' in child &&
        child.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
        (!selector || child.matches(selector))
      )
        items.push(child as HTMLElement)
    }
    return items
  }
}

export function rows(entry: Entry) {
  if (entry.kind === 'source') return [entry.el]
  if (entry.kind === 'zone') return []
  return rowReader(entry)()
}
