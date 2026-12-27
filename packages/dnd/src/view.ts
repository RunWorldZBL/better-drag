import type { Proposal } from './drop.ts'
import { cleanCopy } from './handles.ts'
import type { DragRect } from './model.ts'
import { offset } from './scroll.ts'
import type { DragInfo, SortableOptions } from './types.ts'

export function duplicate(item: HTMLElement) {
  const node = item.cloneNode(true) as HTMLElement
  cleanCopy(item, node)
  node.removeAttribute('id')
  for (const child of node.querySelectorAll('[id]')) child.removeAttribute('id')
  return node
}

function overlay(node: HTMLElement, rect: DragRect, key: string) {
  if (node.parentNode) throw new TypeError('Overlay must be detached')
  node.inert = true
  node.setAttribute(key, '')
  node.setAttribute('aria-hidden', 'true')
  Object.assign(node.style, {
    position: 'fixed',
    pointerEvents: 'none',
    margin: '0',
    boxSizing: 'border-box',
    zIndex: '2147483647',
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
  })
  node.ownerDocument.body.append(node)
  return node
}

export function createPreview(drag: DragInfo, options: SortableOptions, rect: DragRect) {
  if (options.preview === false) return
  const node = options.preview?.(drag) ?? duplicate(drag.item)
  if (!options.preview) {
    node.removeAttribute('name')
    for (const el of node.querySelectorAll('[name]')) el.removeAttribute('name')
  }
  return overlay(node, rect, 'data-bd-preview')
}

export function marker({ drop, zone, anchor, structure }: Proposal) {
  const options = zone.opts
  if (options.placeholder === false) return
  const box = drop.to.getBoundingClientRect()
  const atEnd = drop.index === structure.rows.length
  const node = options.placeholder?.(drop) ?? drop.to.ownerDocument.createElement('div')
  if (options.virtual) {
    const pos = offset(options.virtual, drop.index)
    const horizontal = options.layout === 'horizontal'
    const rect = horizontal
      ? {
          left: box.left + drop.to.clientLeft + pos - drop.to.scrollLeft,
          top: box.top,
          width: 2,
          height: box.height,
        }
      : {
          left: box.left,
          top: box.top + drop.to.clientTop + pos - drop.to.scrollTop,
          width: box.width,
          height: 2,
        }
    return overlay(node, rect, 'data-bd-placeholder')
  }
  if (options.layout === 'grid' || options.layout === 'horizontal') {
    return overlay(
      node,
      {
        left: anchor ? anchor.left + (atEnd ? anchor.width : 0) : box.left,
        top: anchor?.top ?? box.top,
        width: 2,
        height: anchor?.height ?? box.height,
      },
      'data-bd-placeholder',
    )
  }
  const indent = drop.depth * (options.indent ?? 24)
  return overlay(
    node,
    {
      left: box.left + indent,
      top: anchor ? anchor.top + (atEnd ? anchor.height : 0) : box.top,
      width: Math.max(0, box.width - indent),
      height: 2,
    },
    'data-bd-placeholder',
  )
}
