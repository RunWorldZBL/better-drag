import type { Bindings } from '../../tools/performance/runtime.ts'
import type { ScaleCase, ScaleTrial } from '../../tools/performance/scale.ts'

export type ScaleWindow = Window & { library: Bindings; measure(): void; finish(): ScaleTrial }
declare const window: ScaleWindow

// Executed on a new, offline page per combination. Everything here uses public bindings.
export function mount({ kind, count }: ScaleCase) {
  const { drag, gestures, sortable } = window.library
  const handles: { destroy(): void }[] = []
  let capture = 0
  let pressing = false
  let position: number | undefined
  function report(value: number | undefined) {
    if (!pressing) return
    if (position !== undefined) trace.stale++
    position = value
  }
  const trace: ScaleTrial = {
    work: [],
    positions: [],
    target: 0,
    stale: 0,
    startMs: NaN,
    mountMs: NaN,
    destroyMs: NaN,
    drop: NaN,
  }
  window.addEventListener(
    'pointerdown',
    () => {
      capture = performance.now()
    },
    true,
  )
  window.addEventListener(
    'pointermove',
    () => {
      capture = performance.now()
    },
    true,
  )
  window.addEventListener('pointerdown', () => {
    trace.startMs = performance.now() - capture
  })
  const main = document.querySelector('main')
  if (!main) throw Error('Missing measurement container')
  function list(container: HTMLElement) {
    const rows = kind === 'virtual' ? 20 : count
    container.innerHTML =
      `<div style="height:${count * 40}px"></div>` +
      Array.from({ length: rows }, (_, i) => {
        const top = kind === 'grid' ? Math.floor(i / 4) : i
        const left = kind === 'grid' ? i % 4 : 0
        return `<article data-index="${i}" style="top:${top * 40}px;left:${left * 80}px">Row ${i}</article>`
      }).join('')
  }
  let bind: () => void
  if (kind === 'drag' || kind === 'pan') {
    main.innerHTML = `<article>Target</article>${'<div></div>'.repeat(count - 1)}`
    const elements = [...main.children]
    if (!elements.every((element) => element instanceof HTMLElement))
      throw Error('Expected HTML elements in the measurement container')
    bind = () => {
      if (kind === 'drag') {
        handles.push(
          drag(elements, {
            threshold: 0,
            onChange: (e) => {
              report(e.position.y)
            },
          }),
        )
      } else {
        for (const [i, el] of elements.entries()) {
          handles.push(
            gestures(el, {
              recognizers: ['pan'],
              onGesture: (e) => {
                if (i !== 0) trace.stale++
                if (e.phase === 'end') trace.drop = e.translation.y
                else report(e.translation.y)
              },
            }),
          )
        }
      }
    }
  } else {
    const lists = [main]
    if (kind === 'cross') lists.push(document.body.appendChild(document.createElement('main')))
    for (const el of lists) list(el)
    bind = () => {
      for (const el of lists)
        handles.push(
          sortable(el, {
            group: 'bench',
            items: 'article',
            mode: 'controlled',
            autoScroll: false,
            layout: kind === 'grid' ? 'grid' : 'vertical',
            ...(kind === 'virtual' ? { virtual: { count, size: 40 } } : {}),
            onMove: (_, p) => {
              if (pressing && p?.to !== lists.at(-1)) trace.stale++
              report(p?.index)
            },
            onDrop: (p) => {
              trace.drop = p.index
              trace.target = lists.indexOf(p.to)
            },
            onCancel: () => {
              trace.stale++
            },
          }),
        )
    }
  }
  const start = performance.now()
  bind()
  trace.mountMs = performance.now() - start
  window.addEventListener('pointermove', (e) => {
    if (!pressing || !e.isTrusted || e.buttons !== 1) return
    trace.work.push(Number((performance.now() - capture).toFixed(3)))
    trace.positions.push(position ?? NaN)
    position = undefined
  })
  window.measure = () => {
    pressing = true
  }
  window.addEventListener(
    'pointerup',
    () => {
      pressing = false
    },
    true,
  )
  const overlays = () => document.querySelectorAll('[data-bd-preview],[data-bd-placeholder]').length
  window.finish = () => {
    trace.stale += overlays()
    if (kind === 'drag') trace.drop = main.firstElementChild?.getBoundingClientRect().top ?? NaN
    const start = performance.now()
    for (const h of handles) h.destroy()
    trace.destroyMs = performance.now() - start
    trace.stale += overlays()
    return trace
  }
}
