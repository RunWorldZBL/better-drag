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
  })
  position(node, rect)
  node.ownerDocument.body.append(node)
  return node
}

function position(node: HTMLElement, rect: DragRect) {
  Object.assign(node.style, {
    left: `${rect.left}px`,
    top: `${rect.top}px`,
    width: `${rect.width}px`,
    height: `${rect.height}px`,
  })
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

// Updating fixed coordinates on a transitioning node would animate the marker
// behind the pointer. Preserve the host's CSS and mount a new marker instead.
export function canReuseMarker(node: HTMLElement) {
  const style = node.ownerDocument.defaultView?.getComputedStyle(node)
  return style?.transitionDuration === '0s' && style.transitionDelay === '0s'
}

export function marker(proposal: Proposal, reusable?: HTMLElement) {
  const { drop, zone } = proposal
  const options = zone.opts
  if (options.placeholder === false) return
  const box = drop.to.getBoundingClientRect()
  const node = reusable ?? options.placeholder?.(drop) ?? drop.to.ownerDocument.createElement('div')
  const rect = markerRect(proposal, box)
  return reusable ? position(node, rect) : overlay(node, rect, 'data-bd-placeholder')
}

function markerRect({ drop, zone, anchor, structure }: Proposal, box: DragRect) {
  const options = zone.opts
  const atEnd = drop.index === structure.rows.length
  if (options.virtual) {
    const pos = offset(options.virtual, drop.index)
    const horizontal = options.layout === 'horizontal'
    return horizontal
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
  }
  if (options.layout === 'grid' || options.layout === 'horizontal') {
    return {
      left: anchor ? anchor.left + (atEnd ? anchor.width : 0) : box.left,
      top: anchor?.top ?? box.top,
      width: 2,
      height: anchor?.height ?? box.height,
    }
  }
  const indent = drop.depth * (options.indent ?? 24)
  return {
    left: box.left + indent,
    top: anchor ? anchor.top + (atEnd ? anchor.height : 0) : box.top,
    width: Math.max(0, box.width - indent),
    height: 2,
  }
}
