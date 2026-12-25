import { directionOf } from './tracking.ts'
import type { GestureFrame, GestureOptions, GestureRule } from './types.ts'

function fromEdge(rule: GestureRule, frame: GestureFrame, bounds: GestureOptions['bounds']) {
  const { x, y } = frame.origin
  const box =
    typeof bounds === 'function'
      ? bounds()
      : (bounds ?? { x: 0, y: 0, width: Infinity, height: Infinity })
  const side = rule.edge ?? 'left'
  const [gap, inward] = {
    left: [x - box.x, 'right'],
    right: [box.x + box.width - x, 'left'],
    top: [y - box.y, 'down'],
    bottom: [box.y + box.height - y, 'up'],
  }[side] as [number, string]
  return gap >= 0 && gap <= (rule.inset ?? 24) && frame.direction === inward
}

export function stationary(rule: GestureRule, frame: GestureFrame) {
  const device = frame.contacts[0]?.pointerType
  return (
    frame.maxContacts === 1 &&
    frame.maxDistance < (rule.threshold ?? (device === 'mouse' ? 3 : device === 'pen' ? 2 : 6))
  )
}

export function ready(rule: GestureRule, frame: GestureFrame, bounds: GestureOptions['bounds']) {
  const { name, threshold } = rule
  const { translation, rotation, scale, contacts } = frame
  const travel = Math.hypot(translation.x, translation.y)
  if (name === 'multi') return travel >= (threshold ?? 0)
  if (name === 'custom') return rule.recognize?.(frame) ?? false
  if (name === 'tap' || name === 'doubleTap')
    return (
      frame.source === 'up' &&
      stationary(rule, frame) &&
      frame.duration <= (rule.maxDuration ?? 250)
    )
  if (name === 'longPress') return stationary(rule, frame) && frame.duration >= (rule.delay ?? 500)
  if (
    rule.direction &&
    rule.direction !== (name === 'flick' ? directionOf(frame.velocity) : frame.direction)
  )
    return false
  if (name === 'edge' && !fromEdge(rule, frame, bounds)) return false
  if (name === 'swipe')
    return (
      frame.source === 'up' &&
      travel >= (threshold ?? 40) &&
      frame.duration <= (rule.maxDuration ?? 400)
    )
  if (name === 'flick')
    return (
      frame.source === 'up' && travel >= (threshold ?? 6) && frame.speed >= (rule.minSpeed ?? 500)
    )
  if (name === 'pinch')
    return contacts.length >= 2 && Math.abs(frame.pairScale - 1) >= (threshold ?? 0.01)
  if (name === 'rotate')
    return contacts.length >= 2 && Math.abs(frame.pairRotation) >= (threshold ?? 1)
  if (name === 'transform' && (Math.abs(scale - 1) >= 0.01 || Math.abs(rotation) >= 1)) return true
  const device = contacts[0]?.pointerType
  return (
    Math.hypot(translation.x, translation.y) >=
    (threshold ?? (device === 'mouse' ? 3 : device === 'pen' ? 2 : 6))
  )
}
