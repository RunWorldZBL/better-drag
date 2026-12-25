/** Coordinates in the input's logical pixel space. */
export interface GesturePoint {
  x: number
  y: number
}

/** A sample from a single contact. Use one monotonically increasing clock for all contacts. */
export interface ContactInput extends GesturePoint {
  /** Contact transition. Up includes the final position. */
  type: 'down' | 'move' | 'up'
  /** Unique until the contact lifts. */
  id: number
  /** Milliseconds. */
  time: number
  /** Defaults to touch. */
  pointerType?: string
}

/** Wheel input after converting line or page units to pixels. */
export interface WheelInput extends GesturePoint {
  type: 'wheel'
  time: number
  deltaX: number
  deltaY: number
  /** Report zoom intent for a control-wheel or trackpad pinch. */
  ctrlKey?: boolean
}

/** Accepted input samples. */
export type GestureInput = ContactInput | WheelInput

/** Recognized gesture name. */
export type GestureName =
  | 'pan'
  | 'transform'
  | 'pinch'
  | 'rotate'
  | 'swipe'
  | 'flick'
  | 'edge'
  | 'longPress'
  | 'tap'
  | 'doubleTap'
  | 'custom'
  | 'multi'
  | 'wheel'

/** Uniform scale and clockwise rotation around zero, followed by translation. */
export interface GestureTransform extends GesturePoint {
  scale: number
  /** Degrees, positive clockwise in a screen coordinate system. */
  rotation: number
}

/** Last known position of each contact. */
export interface GestureContact extends GesturePoint {
  id: number
  pointerType: string
}

/** Dominant screen axis. */
export type GestureDirection = 'left' | 'right' | 'up' | 'down'

/** Origin and extent in input coordinates. */
export interface GestureRect extends GesturePoint {
  width: number
  height: number
}

/** Per-recognizer settings. */
export interface GestureRule {
  name: GestureName
  /** Wheel zoom exponent per pixel (0.002). */
  sensitivity?: number
  /** Optional output label for multiple rules of the same type. */
  key?: string
  /** Higher numbers compete first (default 0), then declaration order. */
  priority?: number
  /** Dynamic eligibility. Returning false cancels an active rule. */
  when?: (frame: GestureFrame) => boolean
  /** Custom activation predicate. Active rules continue until release or condition loss. */
  recognize?: (frame: GestureFrame) => boolean
  /** Activation threshold in logical pixels, scale units (pinch) or degrees (rotate). */
  threshold?: number
  /** Maximum interval between tap releases in ms (300, exclusive upper bound). */
  interval?: number
  /** Maximum separation between tap centers in pixels (24). */
  radius?: number
  /** Time in ms before a held contact activates (500). */
  delay?: number
  /** Minimum speed for a flick in pixels/s (500). */
  minSpeed?: number
  /** Maximum duration for a swipe in ms (400). */
  maxDuration?: number
  /** Required direction for a swipe, flick or pan. */
  direction?: GestureDirection
  /** Start from this side and travel into the bounds (left). */
  edge?: 'left' | 'right' | 'top' | 'bottom'
  /** Width of the edge zone in pixels (24). */
  inset?: number
}
/** Configuration shared by the pure and Web adapters. */
export interface GestureOptions {
  /** Simultaneously observe any set of recognizers. Defaults to pan. */
  recognizers?: readonly (GestureName | GestureRule)[]
  /** Arbitration strategy. Default simultaneous. */
  mode?: 'simultaneous' | 'exclusive' | 'race' | 'sequence'
  /** Surface for edge recognition. Without bounds the origin is 0,0 and the far edges are unknown. */
  bounds?: GestureRect | (() => GestureRect)
  /** Observes recognized transitions synchronously. */
  onGesture?: (event: GestureEvent) => void
}

/** Data associated with an input sample. */
export interface GestureFrame {
  /** Contacts sampled before removing any lifted finger. */
  contacts: readonly GestureContact[]
  /** Contact or timer that supplied this sample. */
  source: GestureInput['type'] | 'timer'
  /** Whether Ctrl was held during a wheel event. */
  ctrlKey?: boolean
  /** Last changed contact. */
  id: number
  /** Current clock, in milliseconds. */
  time: number
  /** Largest translation magnitude reached. */
  maxDistance: number
  /** Peak number of simultaneous contacts. */
  maxContacts: number
  /** Elapsed time in ms. */
  duration: number
  /** Dominant direction from the start or null for no movement. */
  direction: GestureDirection | null
  /** Average translation velocity over the past 80 ms, in pixels/s. */
  velocity: GesturePoint
  /** Magnitude of velocity in pixels/s. */
  speed: number
  /** First contact's starting point. */
  origin: GesturePoint
  /** Current midpoint in the input space. */
  center: GesturePoint
  /** Total displacement since the first contact. */
  translation: GesturePoint
  /** Displacement since the previous sample, excluding changes of contact membership. */
  delta: GesturePoint
  /** Scale accumulated since the active pair formed. */
  pairScale: number
  /** Rotation accumulated since the active pair formed, in degrees. */
  pairRotation: number
  /** Cumulative scale since first down. */
  scale: number
  /** Cumulative clockwise degrees, continuous through ±180°. */
  rotation: number
  /** Similarity transform preserving the actual focal point during membership changes. */
  transform: GestureTransform
}
/** Recognized transitions for the caller to render. */
export interface GestureEvent extends GestureFrame {
  name: GestureName
  /** Rule key, defaulting to its name. */
  key: string
  /** Present on cancellation. */
  reason?: string
  phase: 'start' | 'update' | 'end' | 'cancel'
}

/** Platform-independent gesture lifetime. */
export interface GestureController {
  /** Submit a normalized sample and flush any earlier timers. */
  input: (sample: GestureInput) => void
  /** Process due timers without requiring motion. */
  advance: (time: number) => void
  /** Absolute time of the next scheduled timer, if any. */
  nextDeadline: () => number | undefined
  /** Abort all contacts and pending timers. Ready for new input afterwards. */
  cancel: (reason?: string) => void
  /** Cancel and ignore all subsequent input. Idempotent. */
  destroy: () => void
}
