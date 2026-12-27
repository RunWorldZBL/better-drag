import { type Entry, rows } from './entry.ts'
import { cleanCopy } from './handles.ts'
import { treeDepth, treeRange } from './model.ts'
import type { DragInfo, DropInfo } from './types.ts'
import { duplicate } from './view.ts'

export type Structure = { rows: HTMLElement[]; depths: number[] | undefined }
export type Proposal = {
  zone: Entry
  drop: DropInfo
  structure: Structure
  anchor: DOMRect | undefined
}

// A preorder tree can change parents without moving a single DOM node.
export function structure(entry: Entry, children = rows(entry)): Structure {
  return { rows: children, depths: entry.opts.layout === 'tree' ? children.map(level) : undefined }
}
export function valid(entry: Entry, before: Structure) {
  const after = rows(entry)
  return (
    before.rows.length === after.length &&
    after.every(
      (row, i) => row === before.rows[i] && (!before.depths || level(row) === before.depths[i]),
    )
  )
}

export function matches(source: Entry, zone: Entry) {
  if (source === zone) return true
  if (source.opts.group !== zone.opts.group) return false
  return source.opts.group !== undefined || (source.kind === 'source' && zone.kind === 'zone')
}

export function selection(source: Entry, item: HTMLElement, { rows: all, depths }: Structure) {
  const selected = source.opts.selected
  const included = new Set(
    selected?.(item) ? all.filter((el) => el === item || selected(el)) : [item],
  )
  if (depths) {
    let end = 0
    for (const [index, row] of all.entries()) {
      if (index < end || !included.has(row)) continue
      for (const i of treeRange(depths, index)) {
        const child = all[i]
        if (child) included.add(child)
        end = i + 1
      }
    }
  }
  const items = all.filter((el) => included.has(el))
  const list = source.opts.virtual
  const indices = all.flatMap((el, i) =>
    included.has(el) ? [list ? (list.index?.(el) ?? Number(el.dataset.index)) : i] : [],
  )
  return { items, indices }
}

export function level(el: HTMLElement) {
  return Number(el.dataset.depth ?? 0)
}

export function depthFor(
  zone: Entry,
  info: DragInfo,
  { depths }: Structure,
  index: number,
  keyboardDepth: number,
) {
  if (!depths) return 0
  const box = zone.el.getBoundingClientRect()
  const desired =
    info.input === 'keyboard'
      ? keyboardDepth
      : info.from === zone.el
        ? level(info.items[0] ?? info.item) +
          (info.point.x - info.start.x) / (zone.opts.indent ?? 24)
        : (info.point.x - box.left + zone.el.scrollLeft) / (zone.opts.indent ?? 24)
  return treeDepth(depths, index, desired, info.from === zone.el && !info.copy ? info.indices : [])
}

export function automatic(source: Entry, zone: Entry) {
  return (
    zone.kind === 'list' &&
    !source.opts.virtual &&
    !zone.opts.virtual &&
    source.opts.mode !== 'controlled' &&
    zone.opts.mode !== 'controlled'
  )
}
export function commit(source: Entry, p: Proposal, original: Structure) {
  const { zone, drop } = p
  if (!automatic(source, zone)) return true
  const clone = source.opts.clone ?? duplicate
  const moving: HTMLElement[] = []
  for (const item of drop.items) {
    moving.push(drop.copy ? clone(item) : item)
    if (drop.signal.aborted) return false
  }
  if (drop.copy) {
    if (new Set(moving).size !== moving.length || moving.some((item) => item.parentNode))
      throw new TypeError('Copy must return a detached new node')
    if (!valid(source, original) || !valid(zone, p.structure)) return false
    if (source.opts.clone) {
      drop.items.forEach((original, i) => {
        const copy = moving[i]
        if (copy) cleanCopy(original, copy, true)
      })
    }
  }
  const selected = new Set(moving)
  const before = p.structure.rows.slice(drop.index).find((item) => !selected.has(item)) ?? null
  if (moving.some((item) => item.contains(zone.el)))
    throw new TypeError('Cannot insert into a descendant')
  const previous = moving.map((item) => ({
    item,
    parent: item.parentNode,
    next: item.nextSibling,
    depth: item.dataset.depth,
  }))
  try {
    let base = Infinity
    for (const [i, item] of moving.entries()) {
      if (zone.opts.layout === 'tree') {
        const old = source.opts.layout === 'tree' ? level(drop.items[i] ?? item) : 0
        if (i === 0 || old <= base || drop.indices[i] !== 1 + (drop.indices[i - 1] ?? 0)) base = old
        item.dataset.depth = String(drop.depth + old - base)
      }
      zone.el.insertBefore(item, before)
      if (drop.signal.aborted) throw new Error('Drop cancelled during insertion')
    }
    return true
  } catch (error) {
    for (const { item, parent, next, depth } of previous.reverse()) {
      if (depth === undefined) delete item.dataset.depth
      else item.dataset.depth = depth
      if (parent) parent.insertBefore(item, next)
      else item.remove()
    }
    throw error
  }
}
