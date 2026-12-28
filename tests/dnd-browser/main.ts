import {
  draggable,
  dropZone,
  fileDrop,
  type SortableOptions,
  sortable,
} from '../../packages/dnd/src/index.ts'
// Consumers also record indices and coordinates in the browser regression tests.
export type LogEntry = string | number | null | (string | number | boolean | undefined)[]
export const log: LogEntry[] = []

export function element(selector: string, root: ParentNode = document) {
  const node = root.querySelector(selector)
  if (!(node instanceof HTMLElement)) throw new Error(`Expected HTML element: ${selector}`)
  return node
}

const bindings: { destroy(): void }[] = []
let finish: (() => void) | undefined
export function destroy() {
  for (const b of bindings) b.destroy()
  finish?.()
}
export function mount({
  multiple,
  reject,
  failure,
  pending,
  ...opts
}: SortableOptions & {
  multiple?: boolean
  reject?: boolean
  failure?: boolean
  pending?: boolean
}) {
  const zone = document.querySelector<HTMLElement>('#files')
  if (zone) {
    bindings.push(
      fileDrop(zone, {
        accept: (file) => file.type === 'text/plain',
        onFiles: (files) => log.push(...files.map((f) => f.name)),
      }),
    )
    return
  }
  const card = document.querySelector<HTMLElement>('#card')
  const bin = document.querySelector<HTMLElement>('#bin')
  if (card && bin) {
    bindings.push(
      draggable(card, { onCancel: ({ reason }) => log.push(reason), onEnd: () => log.push('end') }),
      dropZone(bin, { onDrop: ({ item }) => bin.append(item) }),
    )
    return
  }
  for (const el of document.querySelectorAll('section')) {
    if (opts.virtual) {
      const render = () => {
        const start = Math.floor(el.scrollTop / 40)
        for (const row of el.querySelectorAll('div')) row.remove()
        for (let i = start; i < Math.min(1000, start + 4); i++) {
          const row = document.createElement('div')
          row.textContent = String(i)
          row.dataset.index = String(i)
          Object.assign(row.style, { position: 'absolute', top: `${i * 40}px` })
          el.append(row)
        }
      }
      render()
      el.addEventListener('scroll', render)
    }
    bindings.push(
      sortable(el, {
        ...opts,
        canDrag: (item) => !item.hasAttribute('data-locked'),
        selected: (item) => Boolean(multiple) && item.textContent !== 'B',
        accept: ({ to }) => !to.hasAttribute('data-locked') && !(reject && to.id === 'b'),
        onCancel: ({ reason }) => log.push(reason),
        onDrop: ({ index, indices }) => {
          if (opts.virtual) log.push(`source:${indices[0]}`)
          if (failure) return Promise.reject(new Error('declined'))
          if (pending)
            return new Promise<void>((resolve) => {
              finish = resolve
            })
          log.push(`drop:${index}`)
        },
      }),
    )
  }
}

// Install ordinary consumer callbacks in the page, without serializing functions.
export { draggable, dropZone, fileDrop, sortable }
export function resolveDrop() {
  finish?.()
}
