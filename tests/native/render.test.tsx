import { act, create, type ReactTestRenderer } from 'react-test-renderer'
import type { DragEvent } from '../../packages/core/src/index.ts'
import type { GestureEvent } from '../../packages/gestures/src/model.ts'
import { NativeDragView } from '../../packages/react-native/src/index.ts'

function event(id: number, x: number, y: number) {
  const sample = { identifier: id, pageX: x, pageY: y }
  return { nativeEvent: { ...sample, touches: [sample], changedTouches: [sample] } }
}
test('the native view renders a responder, applies dynamic values and cancels on unmount', () => {
  const seen: (number | string | undefined)[] = []
  const options = {
    onChange: (e: DragEvent) => seen.push(e.position.x),
    onCancel: (e: DragEvent) => seen.push(e.reason),
  }
  let view: ReactTestRenderer
  act(() => {
    view = create(<NativeDragView testID="drag" options={options} />)
  })
  const responder = () =>
    view.root.findAll((n) => n.props.testID === 'drag' && n.props.onResponderGrant)[0].props
  act(() => responder().onResponderGrant(event(5, 20, 0)))
  act(() => responder().onResponderMove(event(5, 30, 0)))
  act(() => view.update(<NativeDragView testID="drag" options={{ ...options, sensitivity: 2 }} />))
  act(() => responder().onResponderMove(event(5, 40, 0)))
  act(() => view.unmount())
  expect(seen).toEqual([10, 30, 0, 'unmount'])
})

import { NativeGestureView } from '../../packages/react-native/src/index.ts'

test('gesture view recognizes a pair and cancels on termination', () => {
  const received: string[] = []
  const options = {
    recognizers: ['pinch', 'rotate'] as const,
    onGesture: (e: GestureEvent) => received.push(`${e.name}:${e.phase}`),
  }
  let view: ReactTestRenderer
  act(() => {
    view = create(<NativeGestureView testID="gesture" options={options} />)
  })
  const responder = () =>
    view.root.findAll((n) => n.props.testID === 'gesture' && n.props.onResponderGrant)[0].props
  act(() => responder().onResponderGrant(event(1, 30, 30)))
  act(() => responder().onResponderStart(event(2, 50, 30)))
  act(() => responder().onResponderMove(event(2, 30, 80)))
  act(() => responder().onResponderTerminate())
  act(() => view.unmount())
  expect(received).toEqual(['pinch:start', 'rotate:start', 'pinch:cancel', 'rotate:cancel'])
})

test('new gesture rules take effect after the active contacts leave', () => {
  const seen: string[] = []
  let view: ReactTestRenderer
  const onGesture = (e: GestureEvent) => seen.push(e.key)
  act(() => {
    view = create(
      <NativeGestureView testID="modes" options={{ recognizers: ['pan'], onGesture }} />,
    )
  })
  const responder = () =>
    view.root.findAll((n) => n.props.testID === 'modes' && n.props.onResponderGrant)[0].props
  act(() => responder().onResponderGrant(event(1, 1, 2)))
  act(() => responder().onResponderMove(event(1, 20, 2)))
  act(() =>
    view.update(<NativeGestureView testID="modes" options={{ recognizers: ['tap'], onGesture }} />),
  )
  act(() => responder().onResponderRelease(event(1, 20, 2)))
  act(() => responder().onResponderGrant(event(2, 1, 2)))
  act(() => responder().onResponderRelease(event(2, 1, 2)))
  act(() => view.unmount())
  expect(seen).toContain('pan')
  expect(seen).toContain('tap')
})

test('transform starts on adding a finger to an active drag and terminates once', () => {
  const events: string[] = []
  const options = {
    secondPointer: 'transform' as const,
    onTransform: (e: GestureEvent) => events.push(e.phase),
  }
  let view: ReactTestRenderer
  act(() => {
    view = create(<NativeDragView testID="transform" options={options} />)
  })
  const responder = () =>
    view.root.findAll((n) => n.props.testID === 'transform' && n.props.onResponderGrant)[0].props
  act(() => responder().onResponderGrant(event(1, 0, 0)))
  act(() => responder().onResponderMove(event(1, 20, 0)))
  expect(events).toEqual([])
  act(() => responder().onResponderStart(event(2, 30, 0)))
  act(() => responder().onResponderMove(event(2, 20, 20)))
  act(() => responder().onResponderTerminate())
  act(() => view.unmount())
  expect(events).toEqual(['start', 'update', 'cancel'])
})
