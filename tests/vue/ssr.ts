import assert from 'node:assert/strict'
import { useDrag, vDrag } from '@better-drag/vue'
import { createSSRApp, h, ref, withDirectives } from 'vue'
import { renderToString } from 'vue/server-renderer'

const app = createSSRApp({
  setup() {
    const target = ref<HTMLElement | null>(null)
    const controller = useDrag(target, () => {
      throw Error('Options must not read browser state during SSR')
    })
    assert.equal(controller.value, null)
    return () =>
      h('main', [h('div', { ref: target }, 'Card'), withDirectives(h('div', 'Badge'), [[vDrag]])])
  },
})
assert.equal(await renderToString(app), '<main><div>Card</div><div>Badge</div></main>')
