import { gestures } from '../../packages/gestures/src/index.ts'
import { type DragController, drag } from '../../packages/web/src/index.ts'

const stable = document.createElement('div')
stable.style.top = '20px'
document.body.append(stable)
let library = false
let durable: DragController | undefined
let transient: HTMLElement | undefined
let dispose: (() => void) | undefined
let presses = 0
let drags = 0
let changed = false
let offset = 0
let completed = false

// One pair of harness listeners on both pages remains throughout the run.
window.addEventListener(
  'pointerdown',
  (e) => {
    changed = false
    if (e.isTrusted) presses++
  },
  true,
)
window.addEventListener(
  'pointermove',
  (e) => {
    if (e.isTrusted && e.buttons === 1 && !changed) {
      drags++
      changed = true
    }
  },
  true,
)

function mount(enabled: boolean) {
  library = enabled
  if (enabled) durable = drag(stable, { threshold: 0, axis: 'x' })
}

function begin(web: boolean) {
  durable?.reset()
  durable?.updateOptions({ axis: web ? 'x' : 'free' })
  transient = document.createElement('div')
  transient.style.top = '160px'
  document.body.append(transient)
  completed = false
  offset = 0
  if (!library) return
  if (web) {
    const controller = drag(transient, {
      threshold: 0,
      onChange(e) {
        offset = e.position.x
      },
      onRelease() {
        completed = true
      },
    })
    dispose = () => controller.destroy()
  } else {
    const binding = gestures(transient, {
      recognizers: ['transform', 'longPress', 'doubleTap', 'multi'],
      onGesture(e) {
        if (e.name !== 'transform') return
        offset = e.translation.x
        if (e.phase === 'end') completed = true
      },
    })
    dispose = binding.destroy
  }
}

function end() {
  const result = {
    durable: durable?.position.x ?? 0,
    offset,
    completed,
    trusted: presses === 2 && drags === 2,
  }
  presses = drags = 0
  dispose?.()
  dispose = undefined
  transient?.remove()
  transient = undefined
  durable?.reset()
  return result
}

function unmount() {
  durable?.destroy()
  durable = undefined
  library = false
}

Object.assign(window, { soak: { mount, begin, end, unmount } })
