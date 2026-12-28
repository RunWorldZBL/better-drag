import { gestures } from 'subject/gestures/src/index.ts'

import type { ComparisonWindow } from './page.ts'

declare const window: ComparisonWindow
window.bindComparison = (target, draw, release) => {
  const control = gestures(target, {
    recognizers: [{ name: 'pinch', threshold: 0 }],
    onGesture(event) {
      if (event.phase === 'end') release()
      else if (event.source === 'move') draw(event.scale, event.maxContacts)
    },
  })
  return () => control.destroy()
}
