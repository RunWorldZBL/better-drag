import { useCallback, useLayoutEffect, useRef } from 'react'
import { AppState, View, type ViewProps } from 'react-native'
import {
  type ContactInput,
  createGestures,
  type GestureController,
  type GestureOptions,
} from '../../gestures/src/model.ts'
import { type NativeSample, nativeContact } from './input.ts'
import { now, responder } from './responders.ts'

/** Configure the shared contact recognizers and responder ownership. */
export interface NativeGestureOptions extends GestureOptions {
  /** Reject new touches and cancel any existing recognition while disabled. */
  disabled?: boolean
  /** Yield to a parent scroll responder when requested. Defaults to false. */
  allowTermination?: boolean
}

/** Bind shared recognizers to a native view. Rules are captured for the life of each gesture. */
export function useNativeGestures(options: NativeGestureOptions = {}) {
  const latest = useRef(options)
  const controller = useRef<GestureController | undefined>(undefined)
  const contacts = useRef(new Set<number>())
  const pendingConfig = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const unschedule = useCallback(() => {
    if (timer.current !== undefined) clearTimeout(timer.current)
    timer.current = undefined
  }, [])
  const cancel = useCallback(
    (reason = 'cancel') => {
      unschedule()
      pendingConfig.current = false
      contacts.current.clear()
      const active = controller.current
      controller.current = undefined
      active?.cancel(reason)
      active?.destroy()
    },
    [unschedule],
  )
  function schedule() {
    unschedule()
    const active = controller.current
    const due = active?.nextDeadline()
    if (!active || due === undefined) return
    timer.current = setTimeout(
      () => {
        if (controller.current !== active) return
        active.advance(now())
        schedule()
      },
      Math.max(0, due - now()),
    )
  }
  function submit(type: ContactInput['type']) {
    return (touches: readonly NativeSample[], time: number) => {
      if (latest.current.disabled) return
      const points = contacts.current
      for (const touch of touches) {
        const id = touch.identifier
        if (type === 'down') {
          if (points.has(id)) continue
          points.add(id)
          controller.current ??= createGestures({
            ...latest.current,
            onGesture: (e) => latest.current.onGesture?.(e),
          })
        } else if (!points.has(id)) continue
        if (type === 'up') points.delete(id)
        controller.current?.input(nativeContact(touch, type, time))
      }
      if (!points.size && pendingConfig.current) cancel('configuration')
      else schedule()
    }
  }
  useLayoutEffect(() => {
    const previous = latest.current
    latest.current = options
    if (options.disabled) cancel('disabled')
    else if (
      previous.mode !== options.mode ||
      previous.recognizers !== options.recognizers ||
      previous.bounds !== options.bounds
    ) {
      if (contacts.current.size) pendingConfig.current = true
      else cancel('configuration')
    }
  })
  useLayoutEffect(() => {
    const state = AppState.addEventListener('change', (value) => {
      if (value !== 'active') cancel('background')
    })
    return () => {
      state.remove()
      cancel('unmount')
    }
  }, [cancel])
  const bind = responder(
    () => !options.disabled,
    () => options.allowTermination ?? false,
    {
      start: submit('down'),
      move: submit('move'),
      end: submit('up'),
      cancel,
    },
  )
  return { bind, cancel }
}

/** Native view props with a gesture configuration. */
export interface NativeGestureViewProps extends ViewProps {
  /** Recognizers, combination policy, and event listener. */
  options?: NativeGestureOptions
}

/** An unstyled gesture surface. The application renders recognized changes. */
export function NativeGestureView({ options, ...props }: NativeGestureViewProps) {
  const gestures = useNativeGestures(options)
  return <View {...gestures.bind} {...props} />
}
