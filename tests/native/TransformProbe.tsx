import { useRef, useState } from 'react'
import { type NativeTouchEvent, Pressable, Text, View } from 'react-native'
import App from '../../examples/native/App.tsx'
import { NativeDragView } from '../../packages/react-native/src/index.ts'

// Independently measure the actual native contact span and heading. XCUITest's
// requested scale can differ from the trajectory it delivers to a simulator.
function measure(touches: readonly NativeTouchEvent[]) {
  const [a, b] = [...touches].sort((u, v) => u.identifier - v.identifier)
  if (!a || !b) return
  const x = b.pageX - a.pageX,
    y = b.pageY - a.pageY
  return { span: Math.hypot(x, y), heading: (Math.atan2(y, x) * 180) / Math.PI }
}

// Test-only screen. The normal example exercises the independent gesture view.
export default function TransformProbe() {
  const [open, setOpen] = useState(false)
  const [summary, setSummary] = useState('Waiting')
  const phases = useRef<string[]>([])
  const movedFirst = useRef(false)
  const first = useRef<ReturnType<typeof measure>>(undefined)
  const [actual, setActual] = useState<{ scale: number; angle: number }>()
  const [expected, setExpected] = useState<{ scale: number; angle: number }>()
  let geometry = ''
  if (actual && expected) {
    const agrees =
      Math.abs(actual.scale - expected.scale) < 0.01 && Math.abs(actual.angle - expected.angle) < 1
    geometry = ` raw=${expected.scale.toFixed(2)}@${Math.round(expected.angle)} matches=${agrees}`
  }
  if (!open) {
    return (
      <View style={{ flex: 1 }}>
        <App />
        <Pressable
          accessibilityRole="button"
          testID="probe-button"
          onPress={() => setOpen(true)}
          style={{
            position: 'absolute',
            bottom: 38,
            right: 22,
            padding: 10,
            backgroundColor: '#fff',
          }}
        >
          <Text style={{ color: '#000' }}>Probe</Text>
        </Pressable>
      </View>
    )
  }
  return (
    <View style={{ flex: 1, paddingTop: 90, backgroundColor: '#fff' }}>
      <Text testID="probe-phases" style={{ color: '#000' }}>
        {summary}
        {geometry}
      </Text>
      <NativeDragView
        testID="probe-surface"
        onTouchStart={({ nativeEvent }) => {
          first.current ??= measure(nativeEvent.touches)
        }}
        onTouchEnd={({ nativeEvent }) => {
          const last = measure([...nativeEvent.touches, ...nativeEvent.changedTouches])
          if (first.current && last) {
            const angle = ((last.heading - first.current.heading + 540) % 360) - 180
            setExpected({ scale: last.span / first.current.span, angle })
          }
        }}
        accessibilityLabel="Drag transform surface"
        style={{ flex: 1, margin: 32, backgroundColor: '#d1defa' }}
        options={{
          mode: 'events',
          secondPointer: 'transform',
          onDown() {
            first.current = undefined
            setExpected(undefined)
            setActual(undefined)
            phases.current = []
            movedFirst.current = false
          },
          onDragStart() {
            if (phases.current.length === 0) movedFirst.current = true
          },
          onTransform(e) {
            if (e.phase !== 'update' || phases.current.at(-1) !== 'update')
              phases.current.push(e.phase)
            if (e.phase === 'end' || e.phase === 'cancel') {
              setActual({ scale: e.scale, angle: e.rotation })
              setSummary(
                `${phases.current.join('/')} contacts=${e.maxContacts} panFirst=${movedFirst.current} scale=${e.scale.toFixed(2)} angle=${Math.round(e.rotation)}`,
              )
            }
          },
        }}
      />
    </View>
  )
}
