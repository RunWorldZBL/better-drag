import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import { gestures } from '../../packages/gestures/src/index.ts'
import { useDrag } from '../../packages/react/src/index.tsx'
import { drag } from '../../packages/web/src/index.ts'

type Scenario = 'blank' | 'native' | 'drag' | 'many' | 'react'
const stage = document.createElement('main')
document.body.append(stage)
let cleanup = () => {}
let renders = 0,
  updates = 0
let samples: number[] = []
let work: number[] = []
let capturing = false
let entered = 0
let target: HTMLElement
let taps = 0

// Installed before the library's capture listener. Bubble observes the synchronous DOM work.
window.addEventListener(
  'pointermove',
  () => {
    entered = performance.now()
  },
  true,
)
window.addEventListener('pointermove', (event) => {
  if (!capturing || !event.isTrusted || event.buttons !== 1) return
  const now = performance.now()
  samples.push(now - event.timeStamp)
  work.push(now - entered)
})
function ReactTarget() {
  renders++
  const binding = useDrag<HTMLDivElement>({
    threshold: 0,
    onChange: () => {
      updates++
    },
  })
  return <div ref={binding.ref} id="target" />
}

function mount(scenario: Scenario, count = 1) {
  cleanup()
  stage.replaceChildren()
  capturing = false
  renders = 0
  updates = 0
  samples = []
  work = []
  const started = performance.now()
  if (scenario === 'react') {
    const root = createRoot(stage)
    flushSync(() => root.render(<ReactTarget />))
    target = stage.querySelector('#target') as HTMLElement
    cleanup = () => root.unmount()
  } else {
    target = document.createElement('div')
    target.id = 'target'
    const elements = [target]
    for (let i = 1; i < count; i++) elements.push(document.createElement('div'))
    stage.append(...elements)
    if (scenario === 'native') {
      const lifetime = new AbortController()
      const { signal } = lifetime
      let start: PointerEvent | undefined
      target.addEventListener(
        'pointerdown',
        (event) => {
          start = event
        },
        { signal },
      )
      window.addEventListener(
        'pointermove',
        (event) => {
          if (!start || start.pointerId !== event.pointerId) return
          target.style.translate = `${event.clientX - start.clientX}px ${event.clientY - start.clientY}px`
        },
        { signal, capture: true },
      )
      window.addEventListener(
        'pointerup',
        () => {
          start = undefined
        },
        { signal },
      )
      cleanup = () => lifetime.abort()
    } else if (scenario === 'blank') {
      cleanup = () => {}
    } else {
      const group = drag(elements, { threshold: 0 })
      cleanup = () => group.destroy()
    }
  }
  const mountMs = performance.now() - started
  const rect = target.getBoundingClientRect()
  capturing = true
  return { mountMs, renders, left: rect.left, top: rect.top }
}
function result() {
  const { left, top } = target.getBoundingClientRect()
  return { samples, work, left, top, renders, updates }
}
function dispatch(kind: string, dx: number) {
  target.dispatchEvent(
    new PointerEvent(kind, {
      pointerType: 'mouse',
      pointerId: 101,
      button: 0,
      buttons: kind === 'pointerup' ? 0 : 1,
      clientX: 40 + dx,
      clientY: 40,
      bubbles: true,
      cancelable: true,
    }),
  )
}
async function frames(scenario: Scenario, count: number) {
  mount(scenario)
  dispatch('pointerdown', 0)
  const times: number[] = []
  for (let i = 0; i < count + 6; i++) {
    const time = await new Promise<number>((resolve) => requestAnimationFrame(resolve))
    if (i >= 5) times.push(time)
    dispatch('pointermove', i + 1)
  }
  dispatch('pointerup', count + 6)
  return times.slice(1).map((time, i) => time - (times[i] ?? 0))
}
function burst(scenario: Scenario, count: number) {
  mount(scenario)
  dispatch('pointerdown', 0)
  const latency: number[] = []
  for (let i = 1; i <= count; i++) {
    const start = performance.now()
    dispatch('pointermove', i % 300)
    latency.push(performance.now() - start)
  }
  dispatch('pointerup', count % 300)
  return { latency, offset: target.getBoundingClientRect().left - 20 }
}
function unmount() {
  capturing = false
  cleanup()
  cleanup = () => {}
  stage.replaceChildren()
}
// Alternate between teardown during an active pointer and after release.
function churn(cycles: number) {
  for (let i = 0; i < cycles; i++) {
    target = document.createElement('div')
    stage.append(target)
    const instance = drag(target)
    dispatch('pointerdown', 0)
    dispatch('pointermove', 10)
    if (i % 2) dispatch('pointerup', 10)
    instance.destroy()
    target.remove()
  }
}
function setupTap() {
  unmount()
  target = document.createElement('div')
  target.id = 'target'
  stage.append(target)
  const g = gestures(target, {
    recognizers: ['tap'],
    onGesture: () => {
      taps++
    },
  })
  cleanup = g.destroy
}
Object.assign(window, {
  perf: { mount, frames, burst, result, unmount, churn, setupTap, taps: () => taps },
})
