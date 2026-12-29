import { drag } from 'better-drag'
import { createSignal, onCleanup, onMount, Show } from 'solid-js'
import { render } from 'solid-js/web'

function DragCard() {
  let card!: HTMLElement
  const [position, setPosition] = createSignal('X 0 · Y 0')

  onMount(() => {
    const controller = drag(card, {
      bounds: 'parent',
      onChange: ({ x, y }) => setPosition(`X ${Math.round(x)} · Y ${Math.round(y)}`),
    })
    onCleanup(() => controller.destroy())
  })

  return (
    <>
      <div class="grid">
        <section ref={card} aria-label="Draggable card" aria-describedby="hint">
          Drag me
        </section>
      </div>
      <output>{position()}</output>
    </>
  )
}

function App() {
  const [mounted, setMounted] = createSignal(true)
  return (
    <>
      <Show when={mounted()}>
        <DragCard />
      </Show>
      <button type="button" onClick={() => setMounted(!mounted())}>
        {mounted() ? 'Unmount' : 'Mount'}
      </button>
    </>
  )
}

const target = document.getElementById('app')
if (!target) throw new Error('Missing #app')
render(App, target)
