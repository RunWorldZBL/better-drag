import { useDrag, vDrag } from '@better-drag/vue'
import type { WebDragOptions } from 'better-drag'
import { h, reactive, ref, withDirectives } from 'vue'

export function useMutations() {
  const grid = ref<HTMLElement | null>(null)
  const result = reactive({ grid: -1, point: -1 })
  const gridOptions = reactive({
    snap: { grid: 100 },
    reducedMotion: false,
    onSnapStart() {
      gridOptions.snap.grid = 30
    },
    onSettled({ x }: { x: number }) {
      result.grid = x
    },
  })
  useDrag(grid, gridOptions)
  const point = { x: 100, y: 0 }
  const pointOptions = reactive({
    snap: { points: [point] },
    reducedMotion: false,
    onSnapStart() {
      const target = pointOptions.snap.points[0]
      if (target) target.x = 55
    },
    onSettled({ x }: { x: number }) {
      result.point = x
    },
  })
  const first = ref<HTMLElement | null>(null)
  const second = ref<HTMLElement | null>(null)
  const a = useDrag(first)
  const b = useDrag(second)
  const source = ref<HTMLElement | null>(null)
  const options = reactive<WebDragOptions>({
    bounds: { left: 0, right: 0, top: 0, bottom: 0 },
  })
  useDrag(source, options)
  Object.assign(window, {
    changeTarget(next: 'A' | 'B') {
      const target = next === 'A' ? a.value : b.value
      if (!target) throw Error('Target not mounted')
      if (options.handoff) options.handoff.target = target
      else options.handoff = { target }
    },
  })
  return () => [
    h('div', { ref: grid, id: 'grid' }, String(result.grid)),
    withDirectives(h('div', { id: 'point' }, String(result.point)), [[vDrag, pointOptions]]),
    h('div', { ref: source, id: 'source' }, 'Source'),
    h('div', { ref: first, id: 'first' }, 'A'),
    h('div', { ref: second, id: 'second' }, 'B'),
  ]
}
