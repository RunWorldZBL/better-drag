<script setup lang="ts">
import { useDrag, vDrag } from '@better-drag/vue'
import { ref } from 'vue'

const card = ref<HTMLElement | null>(null)
const step = ref(10)
const controller = useDrag(card, () => ({
  bounds: 'parent',
  keyboard: { step: step.value },
}))

function resetCard() {
  controller.value?.reset()
}
</script>

<template>
  <main>
    <small>BETTER DRAG / VUE 3</small>
    <h1>Two ways to drag</h1>
    <p id="hint">Drag either tile or focus it and use the arrow keys.</p>
    <label>
      Arrow key step
      <select v-model="step">
        <option :value="10">10 px</option>
        <option :value="25">25 px</option>
      </select>
    </label>

    <section>
      <h2>useDrag</h2>
      <button type="button" @click="resetCard">Reset first tile</button>
      <div class="board">
        <div ref="card" class="tile" aria-describedby="hint">Free</div>
      </div>
    </section>

    <section>
      <h2>v-drag</h2>
      <div class="board lane">
        <div
          v-drag="{ bounds: 'parent', axis: 'x', keyboard: { step } }"
          class="tile"
          aria-describedby="hint"
        >X only</div>
      </div>
    </section>
  </main>
</template>
