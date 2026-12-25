import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { Draggable, useDrag } from '../../packages/react/src/index.tsx'

const root = createRoot(document.getElementById('root') as HTMLElement)
const frames: { renders: number; log: string[] } = { renders: 0, log: [] }
function Surface({ label }: { label: string }) {
  frames.renders++
  const binding = useDrag<HTMLButtonElement>({
    position: { x: 0, y: 0 },
    onChange: ({ x, y }) => frames.log.push(`${label} ${x},${y}`),
    onCancel: (e) => frames.log.push(e.reason ?? 'cancel'),
  })
  return (
    <>
      <button type="button" ref={binding.ref} id="draggable">
        Card
      </button>
      <Draggable id="primitive" options={{ axis: 'x' }}>
        Title
      </Draggable>
    </>
  )
}
function show(label: string) {
  root.render(
    <StrictMode>
      <Surface label={label} />
    </StrictMode>,
  )
}
Object.assign(window, { show, framesLog: frames, unmount: () => root.unmount() })
show('A')
