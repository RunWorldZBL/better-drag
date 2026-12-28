import type { Bindings } from '../../tools/performance/runtime.ts'

export type PanelTask = 'blank' | 'native' | 'drag' | 'pan' | 'list'
export type PanelConfig = {
  task: PanelTask
  frames: number
  title: string
  index: number
  total: number
  primary?: ReturnType<typeof bounds>
}
export type PanelRun = {
  work: number[]
  age: number[]
  intervalsMs: number[]
  frameError: number
  mouseError: number
  steps: number
  releases: number[]
  cancelled: number
  endpoint: number
}
export type PanelWindow = Window & {
  library?: Partial<Bindings>
  interrupted?: boolean
  stopMeasurement(): PanelRun
}
declare const window: PanelWindow

// The headed screen test runs on its own local document. Only the recorder and
// the current binding observe this page. Nothing reads the user's desktop.
export const markup = `<!doctype html><html lang="en"><meta charset="utf-8">
<title>Better Drag · Display test</title><style>
body{margin:0;color:#17181a;background:#fafaf8;font:16px system-ui}
aside{position:absolute;left:380px;top:49px;width:360px}
h1{font-size:32px;letter-spacing:-.05em}
h2{color:#314bde;font-size:24px}
main{position:absolute;inset:0 auto auto 0;width:320px;height:400px;overflow:hidden;background:#e9edff}
article{box-sizing:border-box;width:320px;height:40px;padding:8px 18px;background:#314bde;color:#fff;border-bottom:1px solid #fff;touch-action:none}
[data-bd-placeholder]{background:#ff652e}
</style><body><main></main><aside><h1>Better Drag</h1><h2></h2>
<p>Measuring frame intervals and input handling. Keep this window visible during the test.</p>
<progress></progress></aside></body></html>`

export function bounds() {
  return {
    x: window.screenX,
    y: window.screenY,
    width: window.outerWidth,
    height: window.outerHeight,
    screenWidth: screen.width,
    screenHeight: screen.height,
    focused: document.hasFocus(),
    visible: document.visibilityState === 'visible' && !window.interrupted,
  }
}

// The first pass schedules one synthetic movement per frame. Only the second
// pass uses browser-delivered automation input, checked at every event.
export async function start({ task, frames, title, index, total, primary }: PanelConfig) {
  const heading = document.querySelector('h2')
  const progress = document.querySelector('progress')
  if (!heading || !progress) throw Error('Missing panel status elements')
  heading.textContent = title
  progress.max = total
  progress.value = index
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) window.interrupted = true
  })
  const interrupt = () => {
    window.interrupted = true
  }
  if (primary) {
    window.addEventListener('blur', interrupt)
    window.addEventListener('resize', interrupt)
  }
  function checkWindow() {
    if (!primary) return
    if (
      !document.hasFocus() ||
      document.hidden ||
      window.screenX !== primary.x ||
      window.screenY !== primary.y ||
      window.outerWidth !== primary.width ||
      window.outerHeight !== primary.height ||
      screen.width !== primary.screenWidth ||
      screen.height !== primary.screenHeight
    )
      interrupt()
  }
  const main = document.querySelector('main')
  if (!main) throw Error('Missing panel container')
  const { gestures, drag, sortable } = window.library ?? {}
  const releases: number[] = []
  const trace: PanelRun = {
    work: [],
    age: [],
    intervalsMs: [],
    frameError: 0,
    mouseError: 0,
    steps: 0,
    releases,
    cancelled: 0,
    endpoint: NaN,
  }
  const cancel = () => {
    trace.cancelled++
  }
  let output = 0
  let measuring = false
  let startTime: number
  let row: HTMLElement
  const expected = (y: number) =>
    task === 'list' ? Math.round(y / 40) : task === 'blank' ? 0 : y - 23
  window.addEventListener(
    'pointermove',
    (e) => {
      if (!measuring || !e.isTrusted || e.buttons !== 1) return
      startTime = performance.now()
      output = NaN
    },
    true,
  )
  function draw(y: number) {
    output = y
    row.style.translate = `0px ${y}px`
  }
  const setup = () => {
    main.innerHTML = '<article>Better Drag</article>'
    const article = main.querySelector('article')
    if (!article) throw Error('Missing panel row')
    row = article
    output = 0
    if (task === 'blank') return () => {}
    if (task === 'native') {
      const move = (e: PointerEvent) => {
        if (e.buttons === 1) draw(e.clientY - 23)
      }
      const end = () => releases.push(output)
      window.addEventListener('pointermove', move, true)
      window.addEventListener('pointerup', end, true)
      return () => {
        window.removeEventListener('pointermove', move, true)
        window.removeEventListener('pointerup', end, true)
      }
    }
    if (task === 'drag') {
      if (!drag) throw Error('Missing drag bundle')
      const binding = drag(row, {
        threshold: 0,
        onRelease: (e) => releases.push(e.position.y),
        onCancel: cancel,
        onChange: (e) => {
          output = e.position.y
        },
      })
      return () => binding.destroy()
    }
    if (task === 'pan') {
      main.insertAdjacentHTML('beforeend', '<div></div>'.repeat(999))
      if (!gestures) throw Error('Missing gestures bundle')
      const bindings = Array.from(main.children, (el) =>
        gestures(el, {
          recognizers: [{ name: 'pan', threshold: 0 }],
          onGesture: (e) => {
            if (e.phase === 'cancel') cancel()
            if (e.phase === 'end') releases.push(e.translation.y)
            draw(e.translation.y)
          },
        }),
      )
      return () => {
        for (const b of bindings) b.destroy()
      }
    }
    main.insertAdjacentHTML('beforeend', '<article>Row</article>'.repeat(999))
    if (!sortable) throw Error('Missing sortable bundle')
    const control = sortable(main, {
      mode: 'controlled',
      autoScroll: false,
      onMove: (_, p) => {
        output = p?.index ?? NaN
      },
      onDrop: (p) => {
        releases.push(p.index)
      },
      onCancel: cancel,
    })
    return () => control.destroy()
  }
  function send(type: string, y: number) {
    row.dispatchEvent(
      new PointerEvent(type, {
        clientX: 100,
        clientY: y,
        button: 0,
        buttons: type === 'pointerup' ? 0 : 1,
        isPrimary: true,
        pointerId: 51,
        pointerType: 'mouse',
        bubbles: true,
        cancelable: true,
      }),
    )
  }
  const dispose = setup()
  send('pointerdown', 23)
  let last = NaN
  let y = NaN
  for (let i = 0; i <= frames + 24; i++) {
    const now = await new Promise<number>((resolve) => requestAnimationFrame(resolve))
    checkWindow()
    if (i > 24) trace.intervalsMs.push(Number((now - last).toFixed(3)))
    last = now
    y = 23 + 4 * (60 - Math.abs(((i + 1) % 120) - 60))
    if (task !== 'blank') output = NaN
    send('pointermove', y)
    trace.frameError = Math.max(trace.frameError, Math.abs(output - expected(y)))
  }
  send('pointerup', y)
  if (task !== 'blank' && (releases.length !== 1 || releases[0] !== expected(y)))
    throw Error('Frame pass did not release at the expected position')
  dispose()
  const clean = setup()
  window.addEventListener('pointermove', (e) => {
    if (!measuring || !e.isTrusted || e.buttons !== 1) return
    const now = performance.now()
    trace.work.push(Number((now - startTime).toFixed(3)))
    trace.age.push(Number((now - e.timeStamp).toFixed(3)))
    trace.steps++
    checkWindow()
    if (task === 'blank') output = 0
    trace.mouseError = Math.max(
      trace.mouseError,
      Math.abs(output - expected(e.clientY)),
      Math.abs(e.clientY - (23 + 4 * trace.steps)),
    )
  })
  measuring = true
  window.stopMeasurement = () => {
    measuring = false
    trace.endpoint = task === 'list' ? (releases[1] ?? NaN) : row.getBoundingClientRect().top
    if (task !== 'blank' && (releases.length !== 2 || releases[1] !== expected(263)))
      throw Error('Mouse pass did not release at the expected position')
    clean()
    return trace
  }
}
