import {
  createDragSession,
  type DragAction,
  type DragEvent,
  type DragOptions,
  type DragPhase,
  type DragSession,
  type Point,
} from '../../core/src/index.ts'
import { hasPendingWork } from '../../core/src/session.ts'

export interface TraceEntry {
  /** Responding component. */
  readonly name: string
  /** Normalized input or command. Never includes a DOM node. */
  readonly action: DragAction
  /** Explicit option resets omitted by JSON serialization, restored before replay. */
  readonly cleared?: readonly (keyof DragOptions)[]
}
export interface Recording {
  readonly version: 1
  /** The starting position of each named session. */
  readonly initial: Readonly<Record<string, Point>>
  /** Construction origins for reset(), distinct from the position at recording start. */
  readonly origins?: Readonly<Record<string, Point>>
  /** Ordered commands since record(). Callbacks are excluded. */
  readonly actions: readonly TraceEntry[]
  /** True after losing commands to the limit or ending capture during unfinished input or motion. */
  readonly truncated: boolean
}
export interface Inspection {
  readonly name: string
  readonly event: DragEvent
  /** Input-to-handler delay in ms, measured in the input clock domain. */
  readonly latency: number | null
}
export interface DragConflict {
  /** Contact reported by more than one session. Intentional handoffs may also appear. */
  readonly id: number
  readonly names: readonly string[]
  readonly time: number
}
export interface InspectorSnapshot {
  readonly events: readonly Inspection[]
  readonly conflicts: readonly DragConflict[]
  /** Average of up to 120 presentation intervals. Null before two frames. */
  readonly fps: number | null
  readonly recording: boolean
  readonly truncated: boolean
}
export interface InspectorOptions {
  /** Maximum events and recorded commands. Default 2000. */
  limit?: number
  /** Monotonic clock in ms, corresponding to input timestamps. */
  now?: () => number
  /** Observe each notification while attached. */
  onEvent?: (sample: Inspection) => void
}
export interface ReplayResult {
  readonly position: Point
  readonly phase: DragPhase
  readonly events: readonly DragEvent[]
}

/** Feed an action into a fresh or caller-owned session. No real-time delays. */
export function applyAction(session: DragSession, action: DragAction) {
  switch (action.type) {
    case 'down':
    case 'move':
    case 'up':
    case 'rebase':
      session[action.type](action.input)
      return
    case 'cancel':
      session.cancel(action.reason)
      return
    case 'tick':
      session.tick(action.time)
      return
    case 'moveBy':
    case 'moveTo':
      session[action.type](action.point)
      return
    case 'updateOptions':
      session.updateOptions(action.options)
      return
    case 'reset':
    case 'pause':
    case 'resume':
    case 'enable':
    case 'disable':
    case 'destroy':
      session[action.type]()
      return
    default:
      throw new Error('Unknown drag command')
  }
}

/** Replay one named session. Supply the same motion options and custom math as in the original. */
export function replay(
  recording: Recording,
  options: DragOptions = {},
  name = recording.actions[0]?.name ?? Object.keys(recording.initial)[0],
): ReplayResult {
  if (recording.version !== 1 || !name || !Object.hasOwn(recording.initial, name))
    throw new Error('Unknown recording or target')
  const position = recording.initial[name]
  if (!position) throw new Error('Missing recording origin')
  const { onChange, ...setup } = options
  const origin = recording.origins?.[name] ?? position
  const session = createDragSession({ ...setup, position: origin })
  if (origin.x !== position.x || origin.y !== position.y) session.moveTo(position)
  if (onChange) session.updateOptions({ onChange })
  const events: DragEvent[] = []
  session.on('*', (event) => events.push(event))
  for (const entry of recording.actions) {
    if (entry.name !== name) continue
    if (entry.action.type === 'updateOptions' && entry.cleared?.length) {
      const cleared = Object.fromEntries(entry.cleared.map((key) => [key, undefined]))
      session.updateOptions({ ...entry.action.options, ...cleared })
    } else applyAction(session, entry.action)
  }
  return { position: session.position, phase: session.phase, events }
}

/** Opt-in local inspection. No storage, network requests or global subscriptions. */
export function createDevTools(options: InspectorOptions = {}) {
  const now = options.now ?? (() => performance.now())
  const limit = options.limit ?? 2000
  if (!Number.isInteger(limit) || limit < 1)
    throw new RangeError('limit must be a positive integer')
  const bindings = new Map<string, { session: DragSession; detach: () => void }>()
  let events: Inspection[] = []
  let conflicts: DragConflict[] = []
  let frames: number[] = []
  const contacts = new Map<string, Set<string>>()
  function forget(name: string) {
    for (const [id, set] of contacts) {
      set.delete(name)
      if (!set.size) contacts.delete(id)
    }
  }
  function checkContact(name: string, event: DragEvent) {
    if (['cancel', 'release', 'tap', 'settled'].includes(event.type)) forget(name)
    if (event.type !== 'down' || event.input.id === undefined) return
    const id = event.input.id
    const key = `${event.pointerType}/${id}`
    const names = contacts.get(key) ?? new Set<string>()
    names.add(name)
    contacts.set(key, names)
    if (names.size > 1) {
      if (conflicts.length >= limit) conflicts.shift()
      conflicts.push({ names: [...names], id, time: event.time })
    }
  }
  function frame(time: number) {
    if (destroyed || !Number.isFinite(time) || time <= (frames.at(-1) ?? -Infinity)) return
    if (frames.length > 120) frames.shift()
    frames.push(time)
  }
  function snapshot(): InspectorSnapshot {
    const elapsed = (frames.at(-1) ?? 0) - (frames[0] ?? 0)
    return {
      events: events.slice(),
      conflicts: conflicts.slice(),
      fps: elapsed ? ((frames.length - 1) * 1000) / elapsed : null,
      recording,
      truncated,
    }
  }
  let actions: TraceEntry[] = []
  let initial: Record<string, Point> = Object.create(null)
  let origins: Record<string, Point> = Object.create(null)
  function requireIdle(session: DragSession) {
    if (session.phase !== 'idle' || hasPendingWork(session))
      throw new Error('Record before pressing the target')
  }
  function capture(name: string, session: DragSession) {
    initial[name] = session.position
    origins[name] = session.origin
  }
  let recording = false
  let truncated = false
  let destroyed = false
  function attach(session: DragSession, name = 'drag') {
    if (destroyed) throw new Error('Inspector destroyed')
    if (!name || bindings.has(name) || (recording && Object.hasOwn(initial, name)))
      throw new Error('Expected a unique target name')
    if (recording) {
      requireIdle(session)
      capture(name, session)
    }
    const offAction = session.observe((action) => {
      if (!recording) return
      if (actions.length === limit) {
        truncated = true
        return
      }
      const cleared =
        action.type === 'updateOptions'
          ? (Object.keys(action.options) as (keyof DragOptions)[]).filter(
              (key) => action.options[key] === undefined,
            )
          : []
      actions.push({
        name,
        action: JSON.parse(JSON.stringify(action)),
        ...(cleared.length ? { cleared } : {}),
      })
    })
    const offEvent = session.on('*', (event) => {
      checkContact(name, event)
      const latency = ['down', 'dragMove', 'release', 'tap'].includes(event.type)
        ? Math.max(0, now() - event.input.time)
        : null
      const entry = { name, event, latency }
      if (events.length >= limit) events.shift()
      events.push(entry)
      options.onEvent?.(entry)
    })
    function detach() {
      if (bindings.get(name)?.detach !== detach) return
      if (recording && hasPendingWork(session)) truncated = true
      forget(name)
      offAction()
      offEvent()
      bindings.delete(name)
    }
    bindings.set(name, { session, detach })
    return detach
  }
  function clear() {
    events = []
    contacts.clear()
    frames = []
    conflicts = []
    actions = []
    initial = Object.create(null)
    origins = Object.create(null)
    truncated = recording = false
  }
  function record() {
    if (destroyed) throw new Error('Inspector destroyed')
    for (const { session } of bindings.values()) requireIdle(session)
    clear()
    for (const [name, { session }] of bindings) capture(name, session)
    recording = true
  }
  function stop(): Recording {
    if (recording) {
      for (const { session } of bindings.values()) {
        if (hasPendingWork(session)) truncated = true
      }
    }
    recording = false
    return {
      version: 1,
      initial: { ...initial },
      origins: { ...origins },
      actions: actions.slice(),
      truncated,
    }
  }
  function destroy() {
    for (const { detach } of bindings.values()) detach()
    destroyed = true
    clear()
  }
  function plugin(name = 'drag') {
    return {
      name: `devtools/${name}`,
      install: ({ session }: { session: DragSession }) => attach(session, name),
    }
  }
  return { attach, record, stop, clear, destroy, snapshot, frame, plugin }
}
