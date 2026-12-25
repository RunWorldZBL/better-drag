import type { Session } from './session.ts'
import type { SortableOptions } from './types.ts'
export type Entry = {
  kind: 'list' | 'source' | 'zone'
  el: HTMLElement
  opts: SortableOptions
}
export type Scope = { zones: Set<Entry>; active?: Session }
export function rows(entry: Entry) {
  if (entry.kind === 'source') return [entry.el]
  if (entry.kind === 'zone') return []
  const items: HTMLElement[] = []
  for (const child of entry.el.children) {
    if (
      'style' in child &&
      child.namespaceURI === 'http://www.w3.org/1999/xhtml' &&
      (!entry.opts.items || child.matches(entry.opts.items))
    )
      items.push(child as HTMLElement)
  }
  return items
}
