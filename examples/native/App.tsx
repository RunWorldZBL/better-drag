import { useRef, useState } from 'react'
import { Animated, Pressable, StyleSheet, Text, View } from 'react-native'
import { NativeGestureView, useNativeDrag } from '../../packages/react-native/src/index.ts'

const modes = ['Free', 'Grid', 'Glide'] as const
const gestures = ['transform'] as const

/** A native playground using the same session, constraints and recognizers as Web. */
export default function App() {
  const [mode, setMode] = useState<(typeof modes)[number]>('Free')
  const [width, setWidth] = useState(240)
  const [result, setResult] = useState('Ready')
  const [details, setDetails] = useState('Two fingers')
  const [scale] = useState(() => new Animated.Value(1))
  const [angle] = useState(() => new Animated.Value(0))
  const base = useRef({ scale: 1, angle: 0 })
  const drag = useNativeDrag({
    bounds: { left: 0, top: 0, right: Math.max(0, width - 64), bottom: 144 },
    snap: mode === 'Grid' ? 24 : false,
    inertia: mode === 'Glide',
    bounce: mode === 'Glide',
    onDragStart: () => setResult('Dragging'),
    onCancel: () => setResult('Cancelled'),
    onRelease: () => setResult('Released'),
    onSettled: (e) => setResult(`X ${Math.round(e.x)}   Y ${Math.round(e.y)}`),
  })
  function reset() {
    drag.session.reset()
    scale.setValue(1)
    angle.setValue(0)
    base.current = { scale: 1, angle: 0 }
    setDetails('Two fingers')
    setResult('Ready')
  }
  return (
    <View style={styles.page}>
      <View style={styles.heading}>
        <Text style={styles.brand}>Better Drag</Text>
        <Pressable accessibilityRole="button" testID="reset" onPress={reset} hitSlop={12}>
          <Text style={styles.reset}>Reset</Text>
        </Pressable>
      </View>
      <View style={styles.tabs}>
        {modes.map((m) => (
          <Pressable
            testID={m}
            key={m}
            style={[styles.tab, mode === m && styles.selected]}
            accessibilityRole="button"
            accessibilityState={{ selected: m === mode }}
            onPress={() => setMode(m)}
          >
            <Text style={[styles.tabLabel, mode === m && styles.dark]}>{m}</Text>
          </Pressable>
        ))}
      </View>
      <View style={styles.row}>
        <Text style={styles.label}>Drag the tile</Text>
        <Text testID="position" style={styles.readout}>
          {result}
        </Text>
      </View>
      <View style={styles.board} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          {Array.from({ length: 9 }, (_, row) => row * 24 + 7).map((top) =>
            Array.from({ length: Math.ceil(width / 24) }, (_, column) => column * 24 + 7).map(
              (left) => <View key={`${left}-${top}`} style={[styles.dot, { left, top }]} />,
            ),
          )}
        </View>
        <Animated.View
          testID="tile"
          accessibilityLabel="Draggable tile"
          {...drag.bind}
          style={[styles.tile, drag.style]}
        >
          <Text style={styles.plus}>✥</Text>
        </Animated.View>
      </View>
      <View style={styles.row}>
        <Text style={styles.label}>Pinch and rotate</Text>
        <Text testID="details" style={styles.readout}>
          {details}
        </Text>
      </View>
      <NativeGestureView
        accessible
        testID="rotation"
        accessibilityLabel="Pinch and rotate surface"
        style={[styles.board, styles.surface]}
        options={{
          recognizers: gestures,
          onGesture: (e) => {
            const target =
              e.phase === 'cancel'
                ? base.current
                : {
                    scale: Math.min(2.4, Math.max(0.5, base.current.scale * e.scale)),
                    angle: base.current.angle + e.rotation,
                  }
            scale.setValue(target.scale)
            angle.setValue(target.angle)
            if (e.phase === 'end') {
              base.current = target
              setDetails(`${target.scale.toFixed(2)}×   ${Math.round(target.angle)}°`)
            }
          },
        }}
      >
        <Animated.View
          style={[
            styles.shape,
            {
              transform: [
                { scale },
                {
                  rotate: angle.interpolate({
                    inputRange: [0, 360],
                    outputRange: ['0deg', '360deg'],
                  }),
                },
              ],
            },
          ]}
        >
          <View style={styles.mark} />
        </Animated.View>
      </NativeGestureView>
    </View>
  )
}
const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: '#0d1423',
    paddingHorizontal: 22,
    paddingTop: 70,
    paddingBottom: 32,
  },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 24,
  },
  brand: { color: '#f6f8ff', fontSize: 32, fontWeight: '700', letterSpacing: -1.2 },
  reset: { color: '#8ce6d6', fontSize: 16, fontWeight: '600' },
  tabs: { flexDirection: 'row', padding: 4, borderRadius: 15, backgroundColor: '#202d43' },
  tab: { flex: 1, alignItems: 'center', paddingVertical: 10, borderRadius: 12 },
  tabLabel: { color: '#c7d4e9', fontSize: 15, fontWeight: '600' },
  selected: { backgroundColor: '#93ecd7' },
  dark: { color: '#172c36' },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 24,
    marginBottom: 12,
  },
  label: { color: '#f7faff', fontSize: 18, fontWeight: '600' },
  readout: { color: '#a6b9d7', fontSize: 14, fontVariant: ['tabular-nums'] },
  board: { height: 208, borderRadius: 18, backgroundColor: '#1c293e', overflow: 'hidden' },
  dot: { position: 'absolute', height: 3, width: 3, borderRadius: 2, backgroundColor: '#405573' },
  tile: {
    backgroundColor: '#93ecd7',
    borderRadius: 18,
    width: 64,
    height: 64,
    alignItems: 'center',
    justifyContent: 'center',
  },
  plus: { fontSize: 32, color: '#162937' },
  surface: { alignItems: 'center', justifyContent: 'center', flexShrink: 1, minHeight: 100 },
  shape: { width: 104, height: 76, backgroundColor: '#b6afff', borderRadius: 24, padding: 14 },
  mark: { height: 14, width: 14, backgroundColor: '#312b52', borderRadius: 7 },
})
