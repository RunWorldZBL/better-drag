import type { DragPoint, DragRect, SortLayout } from './model.ts'

// Walk DOM order even if transforms or variable heights put midpoints out of order.
export function findGap(
  point: DragPoint,
  length: number,
  read: (index: number) => DragRect,
  layout: SortLayout | undefined,
) {
  if (layout === 'grid') {
    let row = 0
    let bottom = -Infinity
    let end = length
    for (let i = 0; i < length; i++) {
      const rect = read(i)
      if (rect.top >= bottom && i > 0) {
        if (point.y < (rect.top + bottom) / 2) {
          end = i
          break
        }
        row = i
      }
      bottom = Math.max(bottom, rect.top + rect.height)
    }
    if (end === length && point.y >= bottom) return end
    for (let i = row; i < end; i++) {
      const rect = read(i)
      if (point.x < rect.left + rect.width / 2) return i
    }
    return end
  }
  for (let i = 0; i < length; i++) {
    const r = read(i)
    if (layout === 'horizontal' ? point.x < r.left + r.width / 2 : point.y < r.top + r.height / 2)
      return i
  }
  return length
}
