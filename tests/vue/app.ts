import { useDrag, useDragEffect, vDrag } from 'better-drag/vue'
import { createApp, h, reactive, ref, withDirectives } from 'vue'

import { useMutations } from './mutations.ts'

const key = ref(0)
const label = ref('A')
const settings = reactive({ position: { x: 0, y: 0 }, keyboard: { step: 12 } })
const events: string[] = []
const app = createApp({
  setup() {
    const mutations = useMutations()
    const card = ref<HTMLElement | null>(null)
    const effects: string[] = []
    useDragEffect(card, (element) => {
      const name = element.textContent
      effects.push(`mount ${name}`)
      return () => effects.push(`cleanup ${name}`)
    })
    const controller = useDrag(card, () => {
      const name = label.value
      return {
        position: { x: 0, y: 0 },
        ...(name === 'B' ? { keyboard: false } : {}),
        onChange: ({ x, y }) => events.push(`${name} ${x},${y}`),
        onCancel: (event) => events.push(event.reason ?? 'cancel'),
      }
    })
    Object.assign(window, {
      events,
      effects,
      relocate: () => {
        settings.position.x = 8
        settings.keyboard.step = 5
      },
      update: (name: string) => {
        label.value = name
      },
      replace: () => key.value++,
      active: () => controller.value !== null,
      unmount: () => app.unmount(),
    })
    return () => [
      h('div', { id: 'card', key: key.value, ref: card }, `Drag ${key.value}`),
      withDirectives(h('div', { id: 'badge' }, 'Badge'), [[vDrag, settings]]),
      ...mutations(),
    ]
  },
})
app.mount('#app')
