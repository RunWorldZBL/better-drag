import type { Entry } from './entry.ts'
import { type DragPoint, edgeVelocity, virtualIndex } from './model.ts'
import type { DraggableOptions, VirtualList } from './types.ts'

export function count(list: VirtualList) {
  const value = typeof list.count === 'number' ? list.count : list.count()
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError('Invalid virtual count')
  return value
}
export function offset(list: VirtualList, index: number) {
  const value = typeof list.size === 'number' ? index * list.size : list.size(index)
  if (!Number.isFinite(value) || (typeof list.size === 'number' && list.size <= 0))
    throw new RangeError('Invalid virtual size')
  return value
}
export function gapAtPoint(zone: Entry, point: DragPoint, list: VirtualList) {
  const box = zone.el.getBoundingClientRect()
  const pos =
    zone.opts.layout === 'horizontal'
      ? point.x - box.left - zone.el.clientLeft + zone.el.scrollLeft
      : point.y - box.top - zone.el.clientTop + zone.el.scrollTop
  return virtualIndex(pos, count(list), list.size)
}

export function reveal(zone: Entry, list: VirtualList, index: number) {
  const axis = zone.opts.layout === 'horizontal' ? 'scrollLeft' : 'scrollTop'
  const extent = axis === 'scrollLeft' ? zone.el.clientWidth : zone.el.clientHeight
  const pos = offset(list, index)
  const scroll = zone.el[axis]
  if (pos < scroll) zone.el[axis] = pos
  else if (pos > scroll + extent) zone.el[axis] = pos - extent
}

/** Let the nearest scrollable ancestor consume each axis first. */
function scroll(
  doc: Document,
  point: DragPoint,
  config: Exclude<DraggableOptions['autoScroll'], false>,
  elapsed: number,
) {
  const win = doc.defaultView
  if (!win) return false
  let x = false,
    y = false
  for (let el = doc.elementFromPoint(point.x, point.y); el && !(x && y); el = el.parentElement) {
    const root = el === doc.scrollingElement
    if (el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth) continue
    const box = root
      ? { left: 0, top: 0, width: win.innerWidth, height: win.innerHeight }
      : el.getBoundingClientRect()
    const speed = edgeVelocity(point, box, config?.edge, config?.speed)
    const style = win.getComputedStyle(el)
    const canScroll = (overflow: string) => root || /auto|scroll|overlay/.test(overflow)
    const dx = !x && canScroll(style.overflowX) ? speed.x * elapsed : 0
    const dy = !y && canScroll(style.overflowY) ? speed.y * elapsed : 0
    if (!dx && !dy) continue
    const left = el.scrollLeft,
      top = el.scrollTop
    el.scrollBy({ left: dx, top: dy, behavior: 'instant' })
    x ||= left !== el.scrollLeft
    y ||= top !== el.scrollTop
  }
  return x || y
}

export function autoScroll(entry: Entry, point: () => DragPoint, refresh: () => void) {
  const doc = entry.el.ownerDocument
  const win = doc.defaultView
  const config = entry.opts.autoScroll
  if (config === false || !win) return
  const options = config
  let last = win.performance.now()
  let frame = win.requestAnimationFrame(tick)
  function tick(now: number) {
    frame = win?.requestAnimationFrame(tick) ?? 0
    if (scroll(doc, point(), options, Math.min(0.05, Math.max(0, (now - last) / 1000)))) refresh()
    last = now
  }
  return () => win.cancelAnimationFrame(frame)
}
