import { drag } from 'better-drag'

function element<T extends HTMLElement>(selector: string) {
  const node = document.querySelector<T>(selector)
  if (!node) throw new Error(`Missing ${selector}`)
  return node
}

const sheet = element<HTMLElement>('.sheet')
const viewport = element<HTMLElement>('.viewport')
const rows = element<HTMLOListElement>('ol')
const select = element<HTMLSelectElement>('select')
const reset = element<HTMLButtonElement>('button')
const panelValue = element<HTMLOutputElement>('#panel')
const listValue = element<HTMLOutputElement>('#list')

const panelTravel = 90
element<HTMLElement>('.stage').dataset.travel = String(panelTravel)
sheet.style.top = `${panelTravel + 24}px`

function mount(mode: 'continuous' | 'discrete') {
  panelValue.value = 'Panel 0 px'
  listValue.value = 'List 0 px'

  // Only the panel starts a gesture. The list receives unused motion from it.
  const list = drag(rows, {
    axis: 'y',
    handle: () => false,
    keyboard: false,
    threshold: 0,
    bounds: () => ({
      left: 0,
      right: 0,
      top: Math.min(0, viewport.clientHeight - rows.scrollHeight),
      bottom: 0,
    }),
    onChange: ({ y }) => {
      listValue.value = `List ${Math.round(-y)} px`
    },
  })

  const panel = drag(sheet, {
    axis: 'y',
    bounds: { left: 0, right: 0, top: -panelTravel, bottom: 0 },
    handoff: { axis: 'y', target: list, mode },
    onChange: ({ y }) => {
      panelValue.value = `Panel ${Math.round(-y)} px`
    },
  })

  return () => {
    panel.destroy()
    list.destroy()
  }
}

let dispose = mount('continuous')
function restart() {
  dispose()
  dispose = mount(select.value === 'discrete' ? 'discrete' : 'continuous')
}

select.addEventListener('change', restart)
reset.addEventListener('click', restart)
window.addEventListener('pagehide', (event) => {
  if (!event.persisted) dispose()
})
