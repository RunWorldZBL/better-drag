import { matches } from './drop.ts'
import type { Entry } from './entry.ts'
import type { DragInfo } from './types.ts'

export function keyboardTarget(
  source: Entry,
  all: Set<Entry>,
  current: Entry | undefined,
  event: KeyboardEvent,
) {
  const zones = [...all].filter((zone) => zone.el.isConnected && matches(source, zone))
  if (!current || !zones.includes(current)) return zones.includes(source) ? source : zones[0]
  if (!event.ctrlKey || !event.key.startsWith('Arrow')) return current
  const step = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1
  return zones[(zones.indexOf(current) + zones.length + step) % zones.length]
}

export function keyboardGap(
  zone: Entry,
  info: DragInfo,
  count: number,
  children: HTMLElement[],
  key: string,
  at: number,
) {
  if (key === 'Home') return 0
  if (key === 'End') return count
  if (!key.startsWith('Arrow')) return at
  const backwards = key === 'ArrowLeft' || key === 'ArrowUp'
  const skip = new Set(zone.el === info.from && !info.copy ? info.indices : [])
  let step = 1
  if (zone.opts.layout === 'grid' && (key === 'ArrowUp' || key === 'ArrowDown')) {
    const top = children[0]?.getBoundingClientRect().top ?? 0
    const next = children.findIndex((row, i) => i > 0 && row.getBoundingClientRect().top > top)
    if (next > 0) step = next
  }
  let index = at
  while (step > 0 && (backwards ? index > 0 : index < count)) {
    if (!skip.has(backwards ? index - 1 : index)) step--
    index += backwards ? -1 : 1
  }
  return index
}
