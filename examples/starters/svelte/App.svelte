<script lang="ts">
import { drag } from 'better-drag'

let mounted = $state(true)
let position = $state('X 0 · Y 0')

function draggable(card: HTMLElement) {
  position = 'X 0 · Y 0'
  const controller = drag(card, {
    bounds: 'parent',
    onChange: ({ x, y }) => {
      position = `X ${Math.round(x)} · Y ${Math.round(y)}`
    },
  })
  return () => controller.destroy()
}
</script>

{#if mounted}
  <div class="grid">
    <section {@attach draggable} aria-label="Draggable card" aria-describedby="hint">
      Drag me
    </section>
  </div>
  <output>{position}</output>
{/if}
<button type="button" onclick={() => (mounted = !mounted)}>
  {mounted ? 'Unmount' : 'Mount'}
</button>
