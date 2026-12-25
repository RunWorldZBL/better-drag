import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { AccessibilityInfo, Animated, AppState, type ViewProps } from 'react-native'
import { createNativeDrag, type NativeDragOptions } from './input.ts'
import { now, responder } from './responders.ts'

/** Bind a view to the shared session. Spread bind and attach style to an Animated.View. */
export function useNativeDrag(options: NativeDragOptions = {}) {
  const [driver] = useState(() => createNativeDrag(options))
  const { session } = driver
  const [offset] = useState(() => new Animated.ValueXY({ ...session.position }))
  const previous = useRef(options)
  const frame = useRef<number | undefined>(undefined)
  const live = useRef(false)
  const systemMotion = useRef(false)
  const animate = useCallback(
    function schedule() {
      if (!live.current || frame.current !== undefined || !session.animating) return
      frame.current = requestAnimationFrame(() => {
        frame.current = undefined
        if (live.current && session.tick(now())) schedule()
      })
    },
    [session],
  )
  const unschedule = useCallback(() => {
    if (frame.current !== undefined) cancelAnimationFrame(frame.current)
    frame.current = undefined
  }, [])
  useLayoutEffect(() => {
    live.current = true
    const off = session.on('change', (e) => offset.setValue({ ...e.position }))
    const cancel = session.on('cancel', unschedule)
    const starts = (['inertiaStart', 'bounceStart', 'snapStart'] as const).map((type) =>
      session.on(type, animate),
    )
    const state = AppState.addEventListener('change', (state) => {
      if (state !== 'active') driver.cancel('background')
    })
    function reduce(value: boolean) {
      systemMotion.current = value
      if (previous.current.reducedMotion === undefined)
        session.updateOptions({ reducedMotion: value })
    }
    let current = true
    const reduced = AccessibilityInfo.addEventListener('reduceMotionChanged', (value) => {
      current = false
      reduce(value)
    })
    void AccessibilityInfo.isReduceMotionEnabled().then(
      (value) => {
        if (current) reduce(value)
      },
      () => {},
    )
    return () => {
      current = false
      live.current = false
      unschedule()
      off()
      cancel()
      for (const remove of starts) remove()
      state.remove()
      reduced.remove()
      driver.cancel('unmount')
      // Strict Mode may synchronously reattach this same instance.
      void Promise.resolve().then(() => {
        if (!live.current) driver.destroy()
      })
    }
  }, [animate, driver, offset, session, unschedule])
  useLayoutEffect(() => {
    const prev = previous.current
    previous.current = options
    const patch: NativeDragOptions = {}
    for (const name of new Set([
      ...Object.keys(prev),
      ...Object.keys(options),
    ] as (keyof NativeDragOptions)[])) {
      if (prev[name] !== options[name]) Object.assign(patch, { [name]: options[name] })
    }
    if ('reducedMotion' in patch)
      patch.reducedMotion = options.reducedMotion ?? systemMotion.current
    driver.updateOptions(patch)
  })
  const bind = {
    ...responder(
      () => session.enabled && !session.paused,
      () => options.allowTermination ?? !session.active,
      driver,
    ),
    accessible: true,
    accessibilityRole: 'adjustable' as const,
    accessibilityActions: [{ name: 'increment' }, { name: 'decrement' }],
    onAccessibilityAction: (event) => driver.accessibility(event.nativeEvent.actionName, now()),
    onAccessibilityEscape: () => driver.cancel('escape'),
  } satisfies ViewProps
  return {
    bind,
    style:
      !options.mode || options.mode === 'auto'
        ? { transform: offset.getTranslateTransform() }
        : undefined,
    session,
    cancel: driver.cancel,
    pause() {
      session.pause()
      unschedule()
    },
    resume() {
      session.resume()
      animate()
    },
  }
}

/** View props, plus options for the native drag hook. */
export interface NativeDragViewProps extends ViewProps {
  /** Native input policy, core physics and callbacks. */
  options?: NativeDragOptions
}

/** Unstyled native drag surface. Wrap transformed content in a child to preserve its transform. */
export function NativeDragView({ options, style, ...props }: NativeDragViewProps) {
  const drag = useNativeDrag(options)
  return <Animated.View {...drag.bind} {...props} style={[style, drag.style]} />
}
