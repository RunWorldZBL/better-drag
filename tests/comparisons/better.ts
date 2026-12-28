import { drag } from 'subject/web/src/index.ts'

import type { ComparisonWindow } from './page.ts'

declare const window: ComparisonWindow
window.bindComparison = (target, draw, release) => {
  const control = drag(target, {
    threshold: 0,
    keyboard: false,
    mode: 'events',
    onDragMove: ({ x, y }) => draw(x, y),
    onRelease: release,
  })
  return () => control.destroy()
}
