/** Logical coordinates with positive x right and positive y down. */
export interface Point {
  readonly x: number
  readonly y: number
}

/** Closed rectangle of allowed positions with left <= right and top <= bottom. */
export interface Bounds {
  readonly left: number
  readonly top: number
  readonly right: number
  readonly bottom: number
}

/** Source of normalized input. Adapters translate keyboard intent to logical coordinates. */
export type PointerType = 'mouse' | 'touch' | 'pen' | 'keyboard'

/** One sample from the host. Keep coordinates and contact identity consistent until rebase. */
export interface DragInput extends Point {
  /** Monotonic milliseconds in the same time base as tick(). */
  readonly time: number
  /** Optional contact identity. Only the tracked contact can move or release. */
  readonly id?: number
  /** Defaults to mouse on down. */
  readonly pointerType?: PointerType
  /** Optional normalized pressure supplied unchanged by the adapter. */
  readonly pressure?: number
  /** Set on down for an already activated transfer. The first nonzero delta skips threshold and deadZone. */
  readonly transferred?: boolean
}

/** Pending input can still become a tap. Inertia, bounce and snap require host ticks. */
export type DragPhase =
  | 'idle'
  | 'pending'
  | 'dragging'
  | 'inertia'
  | 'bounce'
  | 'snap'
  | 'paused'
  | 'disabled'
  | 'destroyed'

/** Event names accepted by on(). Option callbacks use the same names prefixed with on. */
export type DragEventType =
  | 'down'
  | 'tap'
  | 'dragStart'
  | 'dragMove'
  | 'release'
  | 'settled'
  | 'cancel'
  | 'inertiaStart'
  | 'bounceStart'
  | 'snapStart'
  | 'change'

/** Lock chooses the first dominant axis. Dynamic permits a later switch. Numbers are degrees. */
export type Axis = 'free' | 'x' | 'y' | 'lock' | 'dynamic' | number

/** Restore the starting position, keep the current value, or additionally request a commit. */
export type CancelBehavior = 'restore' | 'keep' | 'commit'

/** Snapshot at dispatch. The top-level x and y mirror position. */
export interface DragEvent extends Point {
  /** Lifecycle notification or position change. */
  readonly type: DragEventType
  /** Internal phase at dispatch, before the next transition. */
  readonly phase: DragPhase
  /** Current logical position. */
  readonly position: Point
  /** Session start position, independent of coordinate rebasing. */
  readonly initial: Point
  /** Applied movement for this event, zero for lifecycle notifications. */
  readonly delta: Point
  /** Current position minus initial position. */
  readonly displacement: Point
  /** Current velocity in logical units per second. */
  readonly velocity: Point
  /** Unused input on dragMove in input coordinates, including off-axis movement. */
  readonly remaining: Point
  /** Residual velocity for this dragMove in input units per second. */
  readonly remainingVelocity: Point
  /** Latest accepted input sample, unchanged during post-release motion. */
  readonly input: DragInput
  /** Current contact source. */
  readonly pointerType: PointerType
  /** Milliseconds from the latest input or animation frame. */
  readonly time: number
  /** True if current and initial positions differ. */
  readonly changed: boolean
  /** Host-supplied or internal cancellation reason. */
  readonly reason?: string
  /** True on a changed normal completion or explicit cancel-and-commit. */
  readonly commit: boolean
  /** Clockwise degrees of delta in screen coordinates. */
  readonly angle: number
  /** Dominant direction of delta, horizontal on ties. */
  readonly direction: 'left' | 'right' | 'up' | 'down' | 'none'
  /** Magnitude of velocity in units per second. */
  readonly speed: number
  /** Monotonic accepted-contact number, local to this instance. */
  readonly sessionId: number
}

/** Synchronous notification. Session methods can be called from lifecycle handlers. */
export type DragHandler = (event: DragEvent) => void

/** State shared by motion solvers. Velocity uses logical units per second. */
export interface Movement {
  readonly position: Point
  readonly velocity: Point
}

/** Current state before the proposed position is applied. */
export interface ConstraintContext extends Movement {
  readonly initial: Point
  readonly input: DragInput
  readonly phase: DragPhase
}

/** Pure projection into application coordinates, before rectangular bounds are applied. */
export type Constraint = (proposed: Point, context: ConstraintContext) => Point

/** Configure free motion after release. All numeric options must be finite. */
export interface InertiaOptions {
  /** Positive mass, default 1. */
  mass?: number
  /** Nonnegative linear drag coefficient in mass per second, default 6. */
  friction?: number
  /** Nonnegative additional braking in units per second squared, default 0. */
  deceleration?: number
  /** Stop at or below this speed, default 10 units per second. */
  minSpeed?: number
  /** Cap speed during inertia, default 5000 units per second. */
  maxSpeed?: number
  /** Nonnegative time limit, default 5000 ms. */
  maxDuration?: number
  /** Replace the default friction solver. Return finite coordinates and velocity. */
  step?: (state: Movement, seconds: number) => Movement
}

/** Damped spring parameters shared by overscroll recovery and snapping. */
export interface SpringOptions {
  /** Positive mass, default 1. */
  mass?: number
  /** Positive spring constant in mass per second squared, default 260. */
  stiffness?: number
  /** Nonnegative viscous damping coefficient, default 30. */
  damping?: number
  /** Nonnegative speed tolerance, default 1 unit per second. */
  restSpeed?: number
  /** Nonnegative distance tolerance, default 0.1 logical units. */
  restDistance?: number
  /** Finish at the exact target after this many milliseconds, default 3000. */
  maxDuration?: number
}

/** Direct overscroll and inertial response at rectangular bounds. */
export interface BounceOptions extends SpringOptions {
  /** Fraction of direct overscroll displayed, 0..1, default 0.3. */
  elasticity?: number
  /** Fraction of normal velocity retained after an inertial collision, 0..1, default 0.4. */
  restitution?: number
}

/** Resolve a target after direct motion, inertia, or return from overscroll. */
export interface SnapOptions extends SpringOptions {
  /** Nonnegative grid spacing from zero. A zero component leaves its axis untouched. */
  grid?: number | Point
  /** Additional eligible targets in logical coordinates, in tie-break order. */
  points?: readonly Point[]
  /** Maximum distance to an eligible target, unlimited by default. */
  threshold?: number
  /** Pure custom resolver replacing grid and points. Return null to skip snapping. */
  target?: (state: Movement) => Point | null
}

/** Free drag without post-release motion by default. Options can be updated between samples. */
export interface DragOptions {
  /** Initial logical position, default (0, 0). Updating it moves the current position. */
  position?: Point
  /** Defaults to free. A number sets the axis angle in clockwise degrees. */
  axis?: Axis
  /** Cross-axis distance required to switch axis in dynamic mode, default 6. */
  switchThreshold?: number
  /** Nonnegative activation distance, default mouse 3, touch 6, pen 2 and keyboard 0. */
  threshold?: number | Partial<Record<PointerType, number>>
  /** Additional lower bound on activation distance across all devices, default 0. */
  deadZone?: number
  /** Input multiplier, default 1. Use a negative component to reverse an axis. */
  sensitivity?: number | Point
  /** Nonnegative drag resistance, default 0. Motion is divided by 1 + resistance. */
  resistance?: number
  /** Optional inclusive rectangle in logical coordinates. */
  bounds?: Bounds | undefined
  /** Pure custom projection evaluated before rectangular limits. */
  constrain?: Constraint | undefined
  /** Enable velocity-based motion on release, default false. */
  inertia?: boolean | InertiaOptions
  /** Enable elastic response at bounds, default false. */
  bounce?: boolean | BounceOptions
  /** Grid spacing or custom spring target settings, default false. */
  snap?: number | SnapOptions | false
  /** Defaults to restore. Animation takeover and programmatic overrides always keep. */
  cancelBehavior?: CancelBehavior
  /** Allow a new press to take over an animation at its visible position, default true. */
  interruptible?: boolean
  /** Skip inertia and apply spring targets immediately, default false. */
  reducedMotion?: boolean
  /** Replace velocity estimation with a pure function of up to 16 samples from the last 100 ms. */
  velocity?: ((samples: readonly DragInput[]) => Point) | undefined
  /** A contact was accepted, before activation. */
  onDown?: DragHandler
  /** A contact ended without activation. */
  onTap?: DragHandler
  /** Activation distance was reached, before the first movement. */
  onDragStart?: DragHandler
  /** An active input moved, even when a boundary consumed no movement. */
  onDragMove?: DragHandler
  /** Direct dragging ended, before any remaining motion. */
  onRelease?: DragHandler
  /** A normal drag completed with no remaining motion. */
  onSettled?: DragHandler
  /** Pending, direct or animated motion was cancelled. */
  onCancel?: DragHandler
  /** The inertia phase started. */
  onInertiaStart?: DragHandler
  /** Spring recovery from overscroll started. */
  onBounceStart?: DragHandler
  /** A spring started moving to a snap target. */
  onSnapStart?: DragHandler
  /** Position changed via input, animation, restoration, or imperative movement. */
  onChange?: DragHandler
}

/** Reusable instance. The caller owns scheduling, input capture, rendering, and persistence. */
export interface DragSession {
  /** Requested construction position, before bounds. Reset applies current constraints to this point. */
  readonly origin: Point
  /** Current position, including in-progress motion. */
  readonly position: Point
  /** Current phase including pause, disable, and teardown. */
  readonly phase: DragPhase
  /** True after activation while direct input is tracked. */
  readonly active: boolean
  /** True when the host should request another frame. */
  readonly animating: boolean
  /** False when disabled or destroyed. */
  readonly enabled: boolean
  /** Whether host input and motion are suspended. */
  readonly paused: boolean
  /** Instance-local contact number, starting at zero. */
  readonly sessionId: number
  /** True when the new contact was accepted. */
  down(input: DragInput): boolean
  /** True for an activated drag, including a drag back to its start. */
  move(input: DragInput): boolean
  /** Apply the final sample and release. Returns true for an activated drag. */
  up(input: DragInput): boolean
  /** Change the tracked contact without moving the object. */
  rebase(input: DragInput): void
  /** Cancel active or pending work. Returns false when already idle. */
  cancel(reason?: string): boolean
  /** Drive post-release motion. Returns true while another frame is needed. */
  tick(time: number): boolean
  /** Freeze motion. Input movement updates the grab offset and release cancels. */
  pause(): void
  /** Resume without integrating time spent paused. */
  resume(): void
  /** Set a constrained position immediately, interrupting any animation. */
  moveTo(point: Point): void
  /** Offset the visible position, subject to the same limits as moveTo. */
  moveBy(delta: Point): void
  /** Cancel work and restore the construction position within the current limits. */
  reset(): void
  /** Shallow merge. Nested option objects replace their previous values. */
  updateOptions(options: Partial<DragOptions>): void
  /** Accept new input unless the instance was destroyed. */
  enable(): void
  /** Cancel work and reject new input until enabled. */
  disable(): void
  /** Cancel work, release subscriptions, and permanently ignore subsequent commands. */
  destroy(): void
  /** Subscribe to one notification or all events. Returns an unsubscribe function. */
  on(type: DragEventType | '*', handler: DragHandler): () => void
  /** Observe raw commands before processing for recording. Returns an unsubscribe function. */
  observe(handler: (action: DragAction) => void): () => void
}

/** Commands for recording, including unclaimed input. Snapshot application callbacks separately. */
export type DragAction =
  | { type: 'down' | 'move' | 'up' | 'rebase'; input: DragInput }
  | { type: 'cancel'; reason: string }
  | { type: 'tick'; time: number }
  | { type: 'moveTo' | 'moveBy'; point: Point }
  | { type: 'updateOptions'; options: Partial<DragOptions> }
  | { type: 'reset' | 'pause' | 'resume' | 'enable' | 'disable' | 'destroy' }
