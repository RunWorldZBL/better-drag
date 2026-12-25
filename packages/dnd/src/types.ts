import type { Collision, DragPoint, DragRect, SortLayout, VirtualSize } from './model.ts'

/** Cause of an interrupted drag or rejected transaction. */
export type DropReason =
  | 'outside'
  | 'rejected'
  | 'error'
  | 'escape'
  | 'cancel'
  | 'lostcapture'
  | 'blur'
  | 'hidden'
  | 'disabled'
  | 'destroy'
  | 'stale'
/** Drag session data delivered to the source. */
export interface DragInfo {
  /** Pressed element, even if the source window later recycles it. */
  item: HTMLElement
  /** Ordered source elements including selected descendants. */
  items: readonly HTMLElement[]
  /** Absolute source row indices at activation. */
  indices: readonly number[]
  /** Source list or standalone draggable. */
  from: HTMLElement
  /** Current client coordinates. */
  point: DragPoint
  /** Press position in client coordinates. */
  start: DragPoint
  /** Whether to copy instead of moving. */
  copy: boolean
  /** Input device that started the session. */
  input: string
  /** Aborted on invalidation, cancellation or destruction. */
  signal: AbortSignal
}
/** Proposed target, insertion gap and tree level. */
export interface DropInfo extends DragInfo {
  /** Destination list or zone. */
  to: HTMLElement
  /** Insertion gap in the original target, before removing rows. */
  index: number
  /** Proposed new tree depth, zero for flat lists. */
  depth: number
}
/** Original source data and cancellation details. */
export interface CancelInfo extends DragInfo {
  /** Cause of cancellation. */
  reason: DropReason
  /** Original exception on callback or DOM failure. */
  error?: unknown
}
/** Lifecycle controls shared by all Web bindings. */
export interface Binding<T> {
  /** Merge options, cancelling a pending operation first. */
  update(options: Partial<T>): void
  /** Resume input. */
  enable(): void
  /** Cancel and release input overrides. */
  disable(): void
  /** Abort the current drag or pending drop. */
  cancel(): void
  /** Idempotently detach listeners, observers and DOM overrides. */
  destroy(): void
}
/** Target rules and optional drop handler. */
export interface ZoneOptions {
  /** Group name. Unset connects standalone sources to zones and isolates each sortable. */
  group?: string
  /** Return false to block a proposal. All valid proposals are allowed by default. */
  accept?: (drop: DropInfo) => boolean
  /** Called on the receiving zone before mutation. Return false or reject to cancel. */
  onDrop?: (drop: DropInfo) => unknown
  /** Temporarily exclude the zone or source. Defaults to false. */
  disabled?: boolean
}
/** Activation, preview and source notifications. */
export interface DraggableOptions {
  /** Connect equal names. Unset pairs standalone sources with unnamed zones. */
  group?: string
  /** Start with input disabled. Defaults to false. */
  disabled?: boolean
  /** CSS selector for drag activation and keyboard focus. Defaults to the whole item. */
  handle?: string
  /** CSS selector for touch activation and touch-action only. Defaults to handle when omitted or null. */
  touchHandle?: string | null
  /** Travel in logical pixels before activation. Mouse 3, touch 6, pen 2. */
  threshold?: number
  /** Require a dominant initial touch axis and keep perpendicular scrolling. Defaults to free dragging. */
  touchAxis?: 'x' | 'y'
  /** Copy on every drop or according to modifier keys. Defaults to false. */
  copy?: boolean | ((event: PointerEvent | KeyboardEvent) => boolean)
  /** Return a detached node to replace the default clone. False disables the overlay. */
  preview?: false | ((drag: DragInfo) => HTMLElement)
  /** Default pointer hit test. Overlap, closest or custom target scoring are supported. */
  collision?: Collision
  /** Auto-scroll within 40 px of an edge at up to 720 px/s by default. Set false to disable. */
  autoScroll?:
    | false
    | {
        /** Width in logical pixels. Defaults to 40. */
        edge?: number
        /** Maximum logical pixels per second. Defaults to 720. */
        speed?: number
      }
  /** Called once when activation succeeds. */
  onStart?: (drag: DragInfo) => void
  /** Current legal destination, or null on a miss or veto. */
  onMove?: (drag: DragInfo, drop: DropInfo | null) => void
  /** Source notification after a successful drop. */
  onEnd?: (drop: DropInfo) => void
  /** Source notification for a failed or cancelled drag. */
  onCancel?: (cancel: CancelInfo) => void
}
/** Controlled vertical or horizontal window, scrolled by its own container. */
export interface VirtualList {
  /** Total rows, including those outside the DOM. */
  count: number | (() => number)
  /** Logical row extent or absolute boundary lookup. */
  size: VirtualSize
  /** Read an absolute index from a rendered row. Defaults to data-index. */
  index?: (item: HTMLElement) => number
}
/** A source and target for ordered direct children. */
export interface SortableOptions extends DraggableOptions, ZoneOptions {
  /** Direct child selector. Default all HTML children. */
  items?: string
  /** Defaults to vertical. Trees use preorder data-depth rows. */
  layout?: SortLayout
  /** Default auto mode applies accepted DOM changes. Controlled and virtual lists only report proposals. */
  mode?: 'auto' | 'controlled'
  /** Include other selected items when a selected row is picked up. Defaults to single selection. */
  selected?: (item: HTMLElement) => boolean
  /** Guard source items. All rows are draggable by default. */
  canDrag?: (item: HTMLElement) => boolean
  /** Clone each item for copies. The default drops duplicate HTML IDs. */
  clone?: (item: HTMLElement) => HTMLElement
  /** Width of one tree depth in logical pixels. Defaults to 24. */
  indent?: number
  /** Opt in to absolute row positions. All rows are assumed rendered by default. */
  virtual?: VirtualList
  /** Override default midpoint insertion. Out-of-range gaps are rejected. */
  insert?: (point: DragPoint, rects: readonly DragRect[]) => number
  /** Return a detached node for the default 2 px insertion marker, or set false to hide it. */
  placeholder?: false | ((drop: DropInfo) => HTMLElement)
}
