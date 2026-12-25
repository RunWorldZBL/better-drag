import type { GestureResponderEvent, ViewProps } from 'react-native'
import type { NativeSample } from './input.ts'

/** Host responder callbacks use one monotonic clock for both fingers and frame ticks. */
export function responder(
  accept: () => boolean,
  yieldToParent: () => boolean,
  actions: {
    start: (samples: readonly NativeSample[], time: number) => void
    move: (samples: readonly NativeSample[], time: number) => void
    end: (samples: readonly NativeSample[], time: number) => void
    cancel: (reason: string) => void
  },
) {
  function invoke(action: typeof actions.start) {
    return ({ nativeEvent }: GestureResponderEvent) => {
      const samples = nativeEvent.changedTouches?.length
        ? nativeEvent.changedTouches
        : [nativeEvent]
      action(samples, now())
    }
  }
  return {
    onStartShouldSetResponder: accept,
    onResponderGrant: invoke(actions.start),
    onResponderStart: invoke(actions.start),
    onResponderMove: invoke(actions.move),
    onResponderEnd: invoke(actions.end),
    onResponderRelease: invoke(actions.end),
    onResponderTerminationRequest: yieldToParent,
    onResponderTerminate: () => actions.cancel('terminated'),
    onTouchCancel: () => actions.cancel('touch-cancel'),
  } satisfies ViewProps
}

// RN exposes a monotonic clock at runtime without requiring DOM ambient types.
export function now() {
  const host = globalThis as typeof globalThis & { performance?: { now(): number } }
  return host.performance?.now() ?? Date.now()
}
