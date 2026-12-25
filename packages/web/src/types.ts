import type {
  Bounds,
  DragEvent,
  DragEventType,
  DragHandler,
  DragInput,
  DragOptions,
  DragPhase,
  DragSession,
  Point,
} from '../../core/src/index.ts'

export type DragMode = 'auto' | 'controlled' | 'events'
export interface KeyboardOptions {
  /** Arrow key distance in logical pixels. Default 10. */
  step?: number
  /** Arrow key distance when Shift is pressed. Default 50. */
  accelerated?: number
}
export interface DragPlugin {
  /** Unique per controller. A second installation with this key is ignored. */
  name: string
  /** Higher priority plugins are installed first within the initial list. */
  priority?: number
  /** Return teardown for subscriptions, timers and host references. */
  // biome-ignore lint/suspicious/noConfusingVoidType: allow plugins with no teardown return.
  install: (controller: DragController) => void | (() => void)
}
export interface HandoffOptions {
  /** Another drag controller that consumes overflow, even if it is not an ancestor in the DOM. */
  target: DragController
  /** Continuous transfers unused motion now. Discrete waits until a new press. */
  mode?: 'continuous' | 'discrete'
  /** Filter overflow before transferring, e.g. only accept upward vertical movement. */
  when?: (event: DragEvent) => boolean
  /** Limit transfer to a single coordinate. Defaults to both. */
  axis?: 'x' | 'y'
}
export interface WebDragOptions extends Omit<DragOptions, 'bounds'> {
  /** Default auto uses CSS translate. Controlled emits proposals, events makes no style or focus changes. */
  mode?: DragMode
  /** Evaluate on press, resize, updateOptions or explicit refresh. */
  bounds?: Bounds | 'parent' | ((element: HTMLElement) => Bounds)
  /** A descendant selector or a predicate that accepts pointer presses. */
  handle?: string | ((event: PointerEvent) => boolean)
  /** Ignore matching descendants, e.g. links and text fields. */
  ignore?: string
  /** The default reserves both axes on touch screens, except for single-axis drags. False leaves the host style alone. */
  touchAction?: 'none' | 'pan-x' | 'pan-y' | 'manipulation' | 'auto' | false
  /** Arrow keys and Escape by default. */
  keyboard?: boolean | KeyboardOptions
  /** Match prefers-reduced-motion by default. */
  reducedMotion?: boolean
  /** A second pointer on the same element is ignored by default. */
  secondPointer?: 'ignore' | 'cancel' | 'takeover'
  /** Handoff sends both contacts to a recognizer after preserving the current position. */
  onTakeover?: (contacts: readonly [DragInput, DragInput], position: Point) => void
  /** Optional nested movement transfer. */
  handoff?: HandoffOptions | false
  /** Convert pointer coordinates, e.g. to scaled canvas units. */
  mapInput?: (input: DragInput, event: PointerEvent) => DragInput
  /** Initial plugins, in descending priority order. */
  plugins?: readonly DragPlugin[]
  /** Keep a selector group in sync when elements enter or leave the root. */
  live?: boolean
  /** Scope for selector queries, defaults to document. */
  root?: ParentNode
}
export interface DragControls {
  enable(): void
  disable(): void
  pause(): void
  resume(): void
  cancel(reason?: string): void
  reset(): void
  moveTo(position: Point): void
  moveBy(delta: Point): void
  updateOptions(options: Partial<WebDragOptions>): void
  refresh(): void
  destroy(): void
  on(type: DragEventType | '*', listener: DragHandler): () => void
  use(plugin: DragPlugin): () => void
}
export interface DragController extends DragControls {
  readonly element: HTMLElement
  readonly session: DragSession
  readonly phase: DragPhase
  readonly position: Point
  readonly enabled: boolean
  readonly active: boolean
  readonly paused: boolean
  readonly animating: boolean
}
export interface DragGroup extends DragControls {
  readonly instances: readonly DragController[]
  readonly length: number
  at(index: number): DragController | undefined
}
