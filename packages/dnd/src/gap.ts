import type { DragPoint, DragRect, SortLayout } from './model.ts'

// Walk DOM order even if transforms or variable heights put midpoints out of order.
export function findGap(
  point: DragPoint,
  read: (index: number) => DragRect | undefined,
  layout: SortLayout | undefined,
) {
  if (layout === 'grid') {
    let row = 0
    let bottom = -Infinity
    let end = 0
    for (; ; end++) {
      const rect = read(end)
      if (!rect) {
        if (point.y >= bottom) return end
        break
      }
      if (rect.top >= bottom && end > 0) {
        if (point.y < (rect.top + bottom) / 2) break
        row = end
      }
      bottom = Math.max(bottom, rect.top + rect.height)
    }
    for (let i = row; i < end; i++) {
      const rect = read(i)
      if (rect && point.x < rect.left + rect.width / 2) return i
    }
    return end
  }
  for (let i = 0; ; i++) {
    const r = read(i)
    if (!r) return i
    if (layout === 'horizontal' ? point.x < r.left + r.width / 2 : point.y < r.top + r.height / 2)
      return i
  }
}
