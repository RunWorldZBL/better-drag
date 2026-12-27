// Executed on a new, offline page per combination. Everything here uses public bindings.
export function mount({ kind, count }) {
  const { drag, gestures, sortable } = window.library
  const handles = []
  let capture = 0
  let pressing = false
  let up
  let releases = 0
  let releasedDuringUp = false
  function released(value) {
    releasedDuringUp = !!up && up.eventPhase !== Event.NONE
    releases++
    trace.drop = value
  }
  let position
  function report(value) {
    if (!pressing) return
    if (position !== undefined) trace.stale++
    position = value
  }
  const trace = { work: [], positions: [], target: 0, stale: 0 }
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
  // Bracket the native dispatch before installing any library listeners.
  // Pending asynchronous drop decisions and inertia are outside this metric.
  window.addEventListener(
    'pointerup',
    (e) => {
      if (e.isTrusted) {
        capture = performance.now()
        up = e
        pressing = false
      }
    },
    true,
  )
  const main = document.querySelector('main')
  function list(container) {
    const rows = kind === 'virtual' ? 20 : count
    container.innerHTML =
      `<div style="height:${count * 40}px"></div>` +
      Array.from({ length: rows }, (_, i) => {
        const top = kind === 'grid' ? Math.floor(i / 4) : i
        const left = kind === 'grid' ? i % 4 : 0
        return `<article data-index="${i}" style="top:${top * 40}px;left:${left * 80}px">Row ${i}</article>`
      }).join('')
  }
  let bind
  if (kind === 'drag' || kind === 'pan') {
    main.innerHTML = `<article>Target</article>${'<div></div>'.repeat(count - 1)}`
    const elements = [...main.children]
    bind = () => {
      if (kind === 'drag') {
        handles.push(
          drag(elements, {
            threshold: 0,
            onRelease: (e) => released(e.position.y),
            onCancel: () => trace.stale++,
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
                if (e.phase === 'end') released(e.translation.y)
                else if (e.phase === 'cancel') trace.stale++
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
            virtual: kind === 'virtual' ? { count, size: 40 } : undefined,
            onMove: (_, p) => {
              if (pressing && p?.to !== lists.at(-1)) trace.stale++
              report(p?.index)
            },
            onDrop: (p) => {
              released(p.index)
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
  window.addEventListener('pointerdown', () => {
    trace.startMs = performance.now() - capture
  })
  window.addEventListener('pointermove', (e) => {
    if (!pressing || !e.isTrusted || e.buttons !== 1) return
    trace.work.push(Number((performance.now() - capture).toFixed(3)))
    trace.positions.push(position)
    position = undefined
  })
  window.measure = () => {
    pressing = true
    // Install the end probe after any listeners registered on pointerdown.
    window.addEventListener(
      'pointerup',
      (e) => {
        if (e.isTrusted) {
          trace.releaseMs = performance.now() - capture
          trace.releasedOnce = releasedDuringUp && e === up && releases === 1
        }
      },
      { once: true },
    )
  }
  const overlays = () => document.querySelectorAll('[data-bd-preview],[data-bd-placeholder]').length
  window.finish = () => {
    trace.stale += overlays()
    if (kind === 'drag' && trace.drop !== main.firstElementChild.getBoundingClientRect().top)
      trace.stale++
    const start = performance.now()
    for (const h of handles) h.destroy()
    trace.destroyMs = performance.now() - start
    trace.releasedOnce = trace.releasedOnce && releases === 1
    trace.stale += overlays()
    return trace
  }
}
