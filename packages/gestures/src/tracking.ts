import { rotatePoint } from './geometry.ts'
import type { ContactInput, GestureContact, GestureFrame, GesturePoint } from './types.ts'

export function distance(a: GesturePoint, b: GesturePoint) {
  return Math.hypot(a.x - b.x, a.y - b.y)
}
function midpoint([a, b]: readonly GestureContact[]) {
  if (!a) throw new Error('Missing contact')
  return b ? { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } : { x: a.x, y: a.y }
}
function pairChange([a, b]: GestureContact[], [c, d]: GestureContact[]) {
  if (a && b && c && d) {
    const before = distance(b, a),
      after = distance(d, c)
    if (before > 1e-6 && after > 1e-6) {
      const ax = b.x - a.x,
        ay = b.y - a.y,
        bx = d.x - c.x,
        by = d.y - c.y
      return {
        scale: after / before,
        rotation: (Math.atan2(ax * by - ay * bx, ax * bx + ay * by) * 180) / Math.PI,
      }
    }
  }
  return { scale: 1, rotation: 0 }
}

export function directionOf({ x, y }: GesturePoint) {
  if (x === 0 && y === 0) return null
  return Math.abs(x) >= Math.abs(y) ? (x > 0 ? 'right' : 'left') : y > 0 ? 'down' : 'up'
}

export function track() {
  let started = 0,
    maxDistance = 0,
    maxContacts = 0
  const history: { time: number; point: GesturePoint }[] = []
  const points = new Map<number, GestureContact>()
  let origin = { x: 0, y: 0 },
    translation = { x: 0, y: 0 }
  let pairScale = 1,
    pairRotation = 0
  let transform = { x: 0, y: 0, scale: 1, rotation: 0 }
  function record(sample: ContactInput): GestureFrame | undefined {
    const { id, type: source, x, y, time } = sample
    const old = points.get(id)
    if (source === 'down' ? old : !old) return
    if (!points.size) {
      origin = { x, y }
      started = time
    }
    const before = [...points.values()]
    points.set(id, { id, x, y, pointerType: old?.pointerType ?? sample.pointerType ?? 'touch' })
    const contacts = [...points.values()]
    const center = midpoint(contacts)
    // Membership changes have no geometric delta. Up still includes any final movement.
    const previous = source === 'down' ? center : midpoint(before)
    const delta = { x: center.x - previous.x, y: center.y - previous.y }
    translation = { x: translation.x + delta.x, y: translation.y + delta.y }
    const change = pairChange(before, contacts)
    if (source === 'down' && contacts.length === 2) {
      pairScale = 1
      pairRotation = 0
    }
    pairScale *= change.scale
    pairRotation += change.rotation
    const offset = rotatePoint(
      { x: transform.x - previous.x, y: transform.y - previous.y },
      change.rotation,
    )
    transform = {
      x: center.x + offset.x * change.scale,
      y: center.y + offset.y * change.scale,
      rotation: transform.rotation + change.rotation,
      scale: transform.scale * change.scale,
    }
    if (source === 'up') points.delete(id)
    while (history[0] && time - history[0].time > 80) history.shift()
    const first = history[0]
    const velocity =
      first && time > first.time
        ? {
            x: ((translation.x - first.point.x) * 1000) / (time - first.time),
            y: ((translation.y - first.point.y) * 1000) / (time - first.time),
          }
        : { x: 0, y: 0 }
    if (history.at(-1)?.time !== time) history.push({ time, point: translation })
    maxDistance = Math.max(maxDistance, Math.hypot(translation.x, translation.y))
    maxContacts = Math.max(maxContacts, contacts.length)
    const frame: GestureFrame = {
      id,
      source,
      origin,
      time,
      maxDistance,
      maxContacts,
      velocity,
      speed: Math.hypot(velocity.x, velocity.y),
      direction: directionOf(translation),
      duration: time - started,
      contacts,
      center,
      translation,
      delta,
      transform,
      pairScale,
      pairRotation,
      scale: transform.scale,
      rotation: transform.rotation,
    }
    // Up still describes the old pair. The next sample may use a waiting contact.
    if (source === 'up' && points.size >= 2 && (contacts[0]?.id === id || contacts[1]?.id === id)) {
      pairScale = 1
      pairRotation = 0
    }
    return frame
  }
  return { record, empty: () => points.size === 0 }
}
