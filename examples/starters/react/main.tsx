import { useDrag } from 'better-drag/react'
import { StrictMode, useLayoutEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'

type Mode = 'continuous' | 'discrete'
const panelTravel = 90
const walks = [
  'Riverside',
  'Old town',
  'Botanical garden',
  'Clifftop trail',
  'City walls',
  'Market square',
  'Canal bridge',
  'Lighthouse',
]

function Panel({ mode }: { mode: Mode }) {
  const [panelY, setPanelY] = useState(0)
  const [listY, setListY] = useState(0)
  const list = useDrag<HTMLOListElement>({
    axis: 'y',
    handle: () => false,
    keyboard: false,
    threshold: 0,
    bounds: (rows) => ({
      left: 0,
      right: 0,
      top: Math.min(0, (rows.parentElement?.clientHeight ?? 0) - rows.scrollHeight),
      bottom: 0,
    }),
    onChange: ({ y }) => setListY(Math.round(-y)),
  })
  const panel = useDrag<HTMLElement>({
    axis: 'y',
    bounds: { left: 0, right: 0, top: -panelTravel, bottom: 0 },
    onChange: ({ y }) => setPanelY(Math.round(-y)),
  })

  // Both refs are attached now. useDrag cleans up the bindings on unmount.
  useLayoutEffect(() => {
    const target = list.current
    if (target) panel.current?.updateOptions({ handoff: { axis: 'y', target, mode } })
  }, [mode, panel, list])

  return (
    <>
      <div className="stage" data-travel={panelTravel}>
        <section
          className="sheet"
          style={{ top: panelTravel + 24 }}
          aria-label="Weekend walks"
          aria-describedby="hint"
          ref={panel.ref}
        >
          <h2>Weekend walks</h2>
          <div className="viewport">
            <ol ref={list.ref}>
              {walks.map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ol>
          </div>
        </section>
      </div>
      <div className="readout">
        <output id="panel">Panel {panelY} px</output>
        <output id="list">List {listY} px</output>
      </div>
    </>
  )
}

function App() {
  const [mode, setMode] = useState<Mode>('continuous')
  const [revision, reset] = useState(0)
  return (
    <main>
      <small>BETTER DRAG / REACT</small>
      <h1>One drag or two?</h1>
      <p id="hint">
        Drag the panel up past its limit. Try both modes, then try using the arrow keys.
      </p>
      <div className="controls">
        <select
          aria-label="Handoff mode"
          value={mode}
          onChange={(event) =>
            setMode(event.target.value === 'discrete' ? 'discrete' : 'continuous')
          }
        >
          <option value="continuous">Continuous</option>
          <option value="discrete">Lift and drag again</option>
        </select>
        <button type="button" onClick={() => reset((i) => i + 1)}>
          Reset
        </button>
      </div>
      <Panel key={mode + revision} mode={mode} />
    </main>
  )
}

const root = document.getElementById('root')
if (!root) throw new Error('Missing root')
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
