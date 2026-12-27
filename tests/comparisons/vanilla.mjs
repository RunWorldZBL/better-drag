import { DragGesture } from '@use-gesture/vanilla'

window.bindComparison = (target, draw, release) => {
  const control = new DragGesture(
    target,
    ({ movement: [x, y], first, last }) => {
      if (last) release()
      else if (!first) draw(x, y)
    },
    { threshold: 0, pointer: { keys: false } },
  )
  return () => control.destroy()
}
