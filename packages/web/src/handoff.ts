import type { DragInput, DragSession, Point } from '../../core/src/index.ts'
import type { HandoffOptions } from './types.ts'

/** An overflow stream has its own virtual input origin. Never feed total displacement twice. */
export function connectHandoff(
  source: DragSession,
  read: () => HandoffOptions | false | undefined,
) {
  let previous = 0
  let incoming: Point | undefined
  let armed: Point | undefined
  let target: DragSession | undefined
  let pointer: DragInput | undefined
  let contact = 0
  let recipient: DragSession | undefined
  function finish(reason?: string, time?: number) {
    const active = target
    const input = pointer
    target = undefined
    pointer = undefined
    if (!active || !input || active.sessionId !== contact) return
    if (reason !== undefined) active.cancel(reason)
    else active.up({ ...input, time: time ?? input.time })
  }
  source.on('down', (event) => {
    previous = event.time
    const options = read()
    incoming = options && recipient === options.target.session ? armed : undefined
    armed = undefined
  })
  source.on('dragMove', (event) => {
    const opts = read()
    const last = previous
    previous = event.time
    if (!opts || opts.target.session === source || opts.when?.(event) === false) return
    if (!source.active || source.sessionId !== event.sessionId) return
    const delta = {
      x: opts.axis === 'y' ? 0 : event.remaining.x,
      y: opts.axis === 'x' ? 0 : event.remaining.y,
    }
    if (!delta.x && !delta.y) {
      if (event.delta.x || event.delta.y) armed = incoming = undefined
      return
    }
    const next = opts.target.session
    recipient = next
    if (
      opts.mode === 'discrete' &&
      !target &&
      (!incoming || incoming.x * delta.x + incoming.y * delta.y <= 0)
    ) {
      armed = delta
      return
    }
    if (!target) {
      if (!next.enabled || next.paused || next.active || next.phase === 'pending') return
      const start = { ...event.input, x: 0, y: 0, time: last, transferred: true }
      if (!next.down(start)) return
      contact = next.sessionId
      if (!source.active || source.sessionId !== event.sessionId) {
        next.cancel('handoff')
        return
      }
      pointer = start
      target = next
    }
    if (!pointer || target !== next || contact !== next.sessionId) return
    pointer = { ...event.input, x: pointer.x + delta.x, y: pointer.y + delta.y }
    target.move(pointer)
  })
  source.on('release', (event) => finish(undefined, event.time))
  source.on('cancel', (event) => {
    armed = incoming = undefined
    finish(event.reason ?? 'handoff')
  })
  return () => {
    armed = incoming = recipient = undefined
    finish('handoff')
  }
}
