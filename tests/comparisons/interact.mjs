import interact from 'interactjs'

window.bindComparison = (target, draw, release) => {
  let x = 0
  let y = 0
  const control = interact(target).draggable({
    inertia: false,
    listeners: {
      move(event) {
        x += event.dx
        y += event.dy
        draw(x, y)
      },
      end: release,
    },
  })
  return () => control.unset()
}
