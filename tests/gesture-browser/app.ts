import { type GestureEvent, gestures } from '../../packages/gestures/src/index.ts'

const pad = document.querySelector('main')
if (!pad) throw new Error('Missing pad')
const events: GestureEvent[] = []
const handler = gestures(pad, {
  local: true,
  recognizers: ['transform', 'pinch', 'rotate', 'wheel', { name: 'longPress', delay: 90 }],
  preventWheel: true,
  onGesture(e) {
    events.push(e)
    document.body.dataset.phase = `${e.name}/${e.phase}`
  },
})
Object.assign(window, { events, handler })

function multi(nested: boolean) {
  const surface = document.querySelector('main')
  if (!surface) throw new Error('Missing pad')
  const listener = gestures(surface, {
    recognizers: ['multi', 'transform'],
    onGesture: (e) => events.push(e),
  })
  const inner = document.createElement('div')
  inner.style.cssText = 'height:100%;width:100%;touch-action:none'
  surface.append(inner)
  const child = nested
    ? gestures(inner, {
        recognizers: [{ name: 'multi', key: 'child' }],
        onGesture: (e) => events.push(e),
      })
    : undefined
  Object.assign(window, {
    handler: {
      destroy() {
        child?.destroy()
        listener.destroy()
        inner.remove()
      },
    },
  })
}
Object.assign(window, { multi })

function double(reverse: boolean) {
  const strict = { name: 'doubleTap', key: 'strict', radius: 3, interval: 60 } as const
  const wide = { name: 'doubleTap', key: 'wide', radius: 24, interval: 300 } as const
  const surface = document.querySelector('main')
  if (!surface) throw new Error('Missing pad')
  Object.assign(window, {
    handler: gestures(surface, {
      recognizers: reverse ? [strict, wide] : [wide, strict],
      onGesture: (e) => events.push(e),
    }),
  })
}
function expire() {
  const surface = document.querySelector('main')
  if (!surface) throw new Error('Missing pad')
  const binding = gestures(surface, {
    mode: 'exclusive',
    recognizers: [
      { name: 'doubleTap', interval: 0 },
      'tap',
      { name: 'custom', recognize: (f) => f.id === 202 },
    ],
    onGesture(e) {
      events.push(e)
      if (e.name === 'tap') binding.destroy()
    },
  })
  for (const [type, id] of [
    ['pointerdown', 201],
    ['pointerup', 201],
    ['pointerdown', 202],
  ] as const)
    surface.dispatchEvent(
      new PointerEvent(type, { pointerId: id, pointerType: 'touch', bubbles: true }),
    )
  binding.destroy()
}
Object.assign(window, { double, expire })

// Synthetic contacts do not have native capture. Deliver moves outside the pressed
// element to exercise the same fallback path used when capture is unavailable.
function send(element: Element, type: string, x: number, id = 501) {
  element.dispatchEvent(
    new PointerEvent(`pointer${type}`, {
      pointerId: id,
      clientX: x,
      pointerType: 'touch',
      bubbles: true,
    }),
  )
}
Object.assign(window, { gestures, send })

// Playwright evaluates callbacks in this page. Keep its globals local to this suite.
export type GestureWindow = Window & {
  events: typeof events
  handler: Pick<typeof handler, 'destroy'>
  multi: typeof multi
  double: typeof double
  expire: typeof expire
  gestures: typeof gestures
  send: typeof send
}
