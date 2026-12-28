export type Point = [number, number]
export interface Sample {
  input: Point
  output: Point | number
  trusted: boolean
  atMs: number
  ms: number
}

interface ReleaseEvent {
  type: string
  pointerType: string | undefined
  trusted: boolean | undefined
  moves: number
  writes: number
}

export interface Snapshot {
  samples: Sample[]
  writes: number
  releases: number
  releaseEvents: ReleaseEvent[]
  cells: number
  contacts?: number
  endpoint: Point | number
}

export interface ComparisonWindow extends Window {
  bindComparison(
    target: HTMLElement,
    draw: (x: number, y: number) => void,
    release: () => void,
  ): () => void
  dispose(): void
  result(): Snapshot
}

declare const window: ComparisonWindow

// This runs in an isolated document per implementation, workload and repetition.
export function mount({ cells, touch }: { cells: number; touch: boolean }) {
  const target = document.querySelector('main')
  const grid = document.querySelector('section')
  if (!target || !grid) throw new Error('Missing comparison fixture')
  for (let i = 0; i < cells; i++) {
    const item = document.createElement('div')
    item.textContent = String(i)
    grid.append(item)
  }
  const samples: Sample[] = []
  const releaseEvents: ReleaseEvent[] = []
  let current: PointerEvent | undefined
  for (const type of ['pointerdown', 'pointerup', 'pointercancel'] as const) {
    window.addEventListener(
      type,
      (event) => {
        current = event
      },
      true,
    )
  }
  let pressed: number
  window.addEventListener(
    'pointerdown',
    (event) => {
      pressed = event.timeStamp
    },
    { capture: true, once: true },
  )
  let entered: number
  let x = 0,
    y = 0,
    writes = 0
  window.addEventListener(
    'pointermove',
    (event) => {
      current = event
      entered = performance.now()
    },
    true,
  )
  const draw = (dx: number, dy: number) => {
    x = dx
    y = dy
    writes++
    if (touch) {
      target.style.scale = String(dx)
      return
    }
    target.style.translate = `${dx}px ${dy}px`
    if (cells) {
      // A shared, deliberately expensive app layout inside the measured handler.
      grid.style.width = `${600 + dx}px`
      const last = grid.lastElementChild
      if (!last) throw new Error('Missing grid cell')
      last.getBoundingClientRect()
    }
  }
  const dispose = window.bindComparison(target, draw, () => {
    // Event.NONE after dispatch prevents a deferred callback inheriting the last pointerup.
    releaseEvents.push({
      type: current?.eventPhase ? current.type : 'outside',
      pointerType: current?.pointerType,
      trusted: current?.isTrusted,
      moves: samples.length,
      writes,
    })
  })
  window.addEventListener('pointermove', (event) => {
    if (event.buttons !== 1) return
    const now = performance.now()
    samples.push({
      input: [event.clientX, event.clientY],
      trusted: event.isTrusted,
      atMs: event.timeStamp - pressed,
      output: touch ? x : [x, y],
      ms: now - entered,
    })
  })
  window.dispose = dispose
  window.result = () => {
    const { left, top, width } = target.getBoundingClientRect()
    return {
      samples,
      writes,
      releases: releaseEvents.length,
      releaseEvents,
      cells: grid.childElementCount,
      ...(touch ? { contacts: y, endpoint: width / 100 } : { endpoint: [left - 20, top - 20] }),
    }
  }
}

export const html = `<!doctype html><style>
main { position:absolute; left:20px; top:20px; width:100px; height:100px;
  touch-action:none; user-select:none; background:teal; }
section { display:grid; grid-template-columns:repeat(40,1fr); font:8px monospace; }
section div { min-width:0; background:#eee; border:1px solid white; }
</style><section></section><main></main>`
