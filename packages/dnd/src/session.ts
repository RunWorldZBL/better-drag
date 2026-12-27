import {
  automatic,
  commit,
  depthFor,
  level,
  matches,
  type Proposal,
  type Structure,
  selection,
  structure,
  valid,
} from './drop.ts'
import { type Entry, rowReader, rows, type Scope } from './entry.ts'
import { findGap } from './gap.ts'
import { keyboardGap, keyboardTarget } from './keyboard.ts'
import { collisionIndex, type DragRect } from './model.ts'
import { autoScroll, count, gapAtPoint, reveal } from './scroll.ts'
import { isPreorder } from './tree.ts'
import type { DragInfo, DropReason } from './types.ts'
import { canReuseMarker, createPreview, marker } from './view.ts'

type Input = PointerEvent | KeyboardEvent

function validGap(index: number, total: number) {
  return Number.isInteger(index) && index >= 0 && index <= total
}

export class Session {
  readonly source: Entry
  readonly scope: Scope
  readonly info: DragInfo
  readonly doc: Document
  readonly first: Input
  readonly abort = new AbortController()
  readonly listeners = new AbortController()
  readonly box: DOMRect
  target?: Entry
  private preview: HTMLElement | undefined
  private placeholder: HTMLElement | undefined
  private rejected = false
  private started = false
  private released = false
  private proposal: Proposal | null = null
  private keyboardZone: Entry | undefined
  private keyboardRows: Structure | undefined
  private readonly original: Structure
  private stopScroll: (() => void) | undefined
  private gap = 0
  private depth = 0
  private focus: HTMLElement | null = null

  constructor(
    source: Entry,
    item: HTMLElement,
    first: Input,
    scope: Scope,
    children: HTMLElement[],
  ) {
    this.first = first
    this.source = source
    this.scope = scope
    this.doc = item.ownerDocument
    this.box = item.getBoundingClientRect()
    const start =
      'clientX' in first
        ? { x: first.clientX, y: first.clientY }
        : { x: this.box.left + this.box.width / 2, y: this.box.top + this.box.height / 2 }
    this.original = structure(source, children)
    this.info = {
      from: source.el,
      item,
      items: [item],
      indices: [],
      start,
      point: start,
      copy: false,
      input: 'pointerType' in first ? first.pointerType : 'keyboard',
      signal: this.abort.signal,
    }
  }

  listen() {
    // All consumer code runs inside the session lifetime, including callbacks
    // used to assemble the initial selection before onStart.
    try {
      if (this.original.depths && !isPreorder(this.original.depths)) {
        this.close()
        return
      }
      Object.assign(this.info, selection(this.source, this.info.item, this.original))
      if (!this.released) this.install()
    } catch (error) {
      this.cancel('error', error)
    }
  }

  private validIndices() {
    const list = this.source.opts.virtual
    if (!list) return true
    const total = count(list)
    if (this.original.depths && total !== this.original.rows.length) return false
    const { indices } = this.info
    return (
      new Set(indices).size === indices.length &&
      indices.every((index) => Number.isInteger(index) && index >= 0 && index < total)
    )
  }

  private install() {
    if (
      this.info.items.some((item) => this.source.opts.canDrag?.(item) === false) ||
      !this.validIndices()
    ) {
      this.close()
      return
    }
    if (this.released) return
    const doc = this.doc
    const opt = { capture: true, signal: this.listeners.signal }
    const first = this.first
    doc.addEventListener(
      'keydown',
      (e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          this.cancel('escape')
        } else if (e.key === 'Tab') this.cancel('cancel')
        else if (!this.released && !('pointerId' in first)) this.key(e)
      },
      opt,
    )
    doc.defaultView?.addEventListener('blur', () => this.cancel('blur'), {
      signal: this.listeners.signal,
    })
    doc.addEventListener(
      'visibilitychange',
      () => {
        if (doc.hidden) this.cancel('hidden')
      },
      opt,
    )
    if (!('pointerId' in first)) {
      this.focus = doc.activeElement as HTMLElement | null
      this.key(first)
      return
    }
    doc.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerId === first.pointerId) this.move(e)
      },
      opt,
    )
    doc.addEventListener(
      'pointerup',
      (e) => {
        if (this.released || e.pointerId !== first.pointerId) return
        if (!this.started) {
          this.close()
          return
        }
        this.stopClick(e)
        this.move(e)
        void this.release()
      },
      opt,
    )
    doc.addEventListener(
      'pointercancel',
      (e) => {
        if (e.pointerId === first.pointerId) this.cancel('cancel')
      },
      opt,
    )
    doc.addEventListener(
      'dragstart',
      (e) => {
        if (!this.released && this.info.item.contains(e.target as Node)) e.preventDefault()
      },
      opt,
    )
    doc.addEventListener(
      'lostpointercapture',
      (e) => {
        if (e.target === this.source.el && !this.released && e.pointerId === first.pointerId)
          this.cancel('lostcapture')
      },
      opt,
    )
  }

  private stopClick(event: PointerEvent) {
    const win = this.doc.defaultView
    if (!win) return
    const suppress = (e: MouseEvent) => {
      if (e.detail && (!('pointerId' in e) || e.pointerId === event.pointerId)) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
    }
    const restore = () => {
      win.removeEventListener('pointerdown', restore, true)
      win.removeEventListener('click', suppress, true)
    }
    win.addEventListener('click', suppress, true)
    win.addEventListener('pointerdown', restore, true)
    win.setTimeout(restore, 0)
  }

  private key(event: KeyboardEvent) {
    const key = event.key
    const activate = key === ' ' || key === 'Enter'
    if (
      !activate &&
      !['ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)
    )
      return
    event.preventDefault()
    if (this.started && activate && event.repeat) return
    try {
      const { source, info } = this
      const copy = source.opts.copy
      info.copy = typeof copy === 'function' ? copy(event) : (copy ?? false)
      if (this.released) return
      if (this.started && activate) {
        // The release chord can permit a previously rejected copy, or veto
        // a previously valid move. Never retarget to a changed destination.
        const zone = this.keyboardZone
        const saved = this.keyboardRows
        if (zone && saved && !this.current(zone, saved)) {
          this.cancel('stale')
          return
        }
        this.proposal = zone && saved ? this.propose(zone, saved, this.gap) : null
        void this.release()
        return
      }
      if (!this.started) {
        this.started = true
        source.opts.onStart?.(info)
        if (this.released) return
      }
      const zone = keyboardTarget(source, this.scope.zones, this.keyboardZone, event)
      if (!zone) {
        this.keyboardZone = undefined
        this.keyboardRows = undefined
        this.show(null)
        return
      }
      const children = rows(zone)
      const list = zone.opts.virtual
      if (zone !== this.keyboardZone) {
        this.gap = zone === source ? (info.indices[0] ?? 0) : 0
        this.depth = zone === source ? level(info.items[0] ?? info.item) : 0
      } else if (zone.opts.layout === 'tree' && (key === 'ArrowLeft' || key === 'ArrowRight')) {
        this.depth += key === 'ArrowRight' ? 1 : -1
      } else
        this.gap = keyboardGap(
          zone,
          info,
          list ? count(list) : children.length,
          children,
          key,
          this.gap,
        )
      this.keyboardZone = zone
      this.keyboardRows = structure(zone, children)
      const item = children[this.gap] ?? children.at(-1) ?? zone.el
      if (list) reveal(zone, list, this.gap)
      else item.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
      const box = item.getBoundingClientRect()
      info.point = { x: box.left, y: box.top }
      const read = (i: number) =>
        children[i] === item ? box : children[i]?.getBoundingClientRect()
      this.show(this.propose(zone, this.keyboardRows, this.gap, read))
    } catch (error) {
      this.cancel('error', error)
    }
  }

  private move(event: PointerEvent) {
    if (this.released) return
    const { info, source } = this
    const dx = event.clientX - info.start.x,
      dy = event.clientY - info.start.y
    const threshold =
      source.opts.threshold ?? (info.input === 'touch' ? 6 : info.input === 'pen' ? 2 : 3)
    if (!this.started && Math.hypot(dx, dy) < threshold) return
    const axis = source.opts.touchAxis
    if (
      !this.started &&
      info.input === 'touch' &&
      axis &&
      (axis === 'x' ? Math.abs(dx) < Math.abs(dy) : Math.abs(dy) < Math.abs(dx))
    ) {
      this.close()
      return
    }
    info.point = { x: event.clientX, y: event.clientY }
    event.preventDefault()
    try {
      const copy = source.opts.copy
      info.copy = typeof copy === 'function' ? copy(event) : (copy ?? false)
      if (this.released) return
      if (!this.started) {
        if (info.items.some((item) => source.opts.canDrag?.(item) === false)) {
          this.close()
          return
        }
        if (this.released) return
        this.started = true
        if (source.el.isConnected && 'pointerId' in this.first) {
          try {
            source.el.setPointerCapture(this.first.pointerId)
          } catch {
            /* synthetic and retired pointers do not support capture */
          }
        }
        this.stopScroll = autoScroll(
          source,
          () => info.point,
          () => {
            try {
              this.refresh()
            } catch (error) {
              this.cancel('error', error)
            }
          },
        )
        this.preview = createPreview(info, source.opts, this.box)
        if (this.released) {
          this.preview?.remove()
          return
        }
        source.opts.onStart?.(info)
      }
      if (this.released) return
      if (this.preview) this.preview.style.transform = `translate(${dx}px,${dy}px)`
      this.refresh()
    } catch (error) {
      this.cancel('error', error)
    }
  }

  private refresh() {
    const { point, start } = this.info
    const box = {
      left: this.box.left + point.x - start.x,
      top: this.box.top + point.y - start.y,
      width: this.box.width,
      height: this.box.height,
    }
    this.show(this.hit(box))
  }
  private hit(box: DragRect) {
    this.rejected = false
    const zones = [...this.scope.zones].filter((z) => matches(this.source, z) && z.el.isConnected)
    const hit = this.doc.elementFromPoint(this.info.point.x, this.info.point.y)
    const sorted =
      !this.source.opts.collision || this.source.opts.collision === 'pointer'
        ? zones.filter((z) => z.el.contains(hit)).sort((a, b) => (a.el.contains(b.el) ? 1 : -1))
        : zones
    const rects = sorted.map((z) => z.el.getBoundingClientRect())
    const zone = sorted[collisionIndex(this.info.point, box, rects, this.source.opts.collision)]
    if (!zone) return null
    // A controlled list only needs rows through the gap. Automatic commits
    // need a full snapshot, as do tree validation and custom gap policies.
    const collect =
      zone.kind === 'list' &&
      !automatic(this.source, zone) &&
      zone.opts.layout !== 'tree' &&
      !zone.opts.insert &&
      !zone.opts.accept &&
      !zone.opts.placeholder
        ? rowReader(zone)
        : undefined
    const children = collect ? collect(0) : rows(zone)
    const rectsItems = zone.opts.insert ? children.map((el) => el.getBoundingClientRect()) : []
    const read = (i: number) => {
      // Grow the prefix geometrically to avoid alternating selector and layout
      // reads one row at a time for gaps far down the list.
      if (collect && i === children.length) collect(2 * i + 1)
      const row = children[i]
      if (row) rectsItems[i] ??= row.getBoundingClientRect()
      return rectsItems[i]
    }
    const index =
      zone.opts.insert?.(this.info.point, rectsItems) ??
      (zone.opts.virtual
        ? gapAtPoint(zone, this.info.point, zone.opts.virtual)
        : findGap(this.info.point, read, zone.opts.layout))
    return this.propose(zone, structure(zone, children), index, read)
  }

  private propose(
    zone: Entry,
    saved: Structure,
    index: number,
    read?: (index: number) => DOMRect | undefined,
  ) {
    const total = zone.opts.virtual ? count(zone.opts.virtual) : saved.rows.length
    this.rejected = false
    const depth =
      validGap(index, total) && (!saved.depths || total === saved.rows.length)
        ? depthFor(zone, this.info, saved, index, this.depth)
        : null
    if (depth === null) {
      this.rejected = true
      return null
    }
    this.depth = depth
    const drop = { ...this.info, to: zone.el, index, depth }
    if (zone.opts.accept?.(drop) === false) {
      this.rejected = true
      return null
    }
    // An accept callback may redirect the drop to a different gap.
    if (drop.index !== index) {
      const redirected = validGap(drop.index, total)
        ? depthFor(zone, this.info, saved, drop.index, drop.depth)
        : null
      if (redirected === null) {
        this.rejected = true
        return null
      }
      drop.depth = redirected
    }
    const anchor =
      !zone.opts.virtual && saved.rows.length
        ? read?.(saved.rows[drop.index] ? drop.index : saved.rows.length - 1)
        : undefined
    return { zone, structure: saved, anchor, drop }
  }

  private show(proposal: Proposal | null) {
    // Only the built-in marker belongs to us across moves. Factories must
    // receive each proposal after the previous overlay has been detached.
    const reusable =
      proposal &&
      proposal.zone === this.target &&
      proposal.zone.opts.placeholder === undefined &&
      this.placeholder?.parentNode === this.doc.body &&
      canReuseMarker(this.placeholder)
        ? this.placeholder
        : undefined
    if (!reusable) this.placeholder?.remove()
    this.proposal = proposal
    if (this.released) return
    if (proposal) {
      this.target = proposal.zone
      if (proposal.zone.kind === 'list') this.placeholder = marker(proposal, reusable)
    } else delete this.target
    if (this.released) {
      this.placeholder?.remove()
      return
    }
    this.source.opts.onMove?.(this.info, proposal?.drop ?? null)
  }

  private current(zone: Entry, target: Structure) {
    if (!this.scope.zones.has(zone) || !zone.el.isConnected || !this.source.el.isConnected)
      return false
    return (
      !automatic(this.source, zone) || (valid(this.source, this.original) && valid(zone, target))
    )
  }

  private async release() {
    if (this.released) return
    this.released = true
    this.stopScroll?.()
    const p = this.proposal
    if (!p) {
      this.cancel(this.rejected ? 'rejected' : 'outside')
      return
    }
    this.target = p.zone
    this.preview?.remove()
    this.placeholder?.remove()
    try {
      if (!this.validIndices() || !this.current(p.zone, p.structure)) {
        this.cancel('stale')
        return
      }
      if (
        !this.source.opts.virtual &&
        this.info.items.some((item) => this.source.opts.canDrag?.(item) === false)
      ) {
        this.cancel('rejected')
        return
      }
      if (this.scope.active !== this) return
      const result = p.zone.opts.onDrop?.(p.drop)
      const accepted =
        result && typeof (result as PromiseLike<unknown>).then === 'function'
          ? await result
          : result
      if (this.scope.active !== this) return
      if (accepted === false) {
        this.cancel('rejected')
        return
      }
      if (automatic(this.source, p.zone) && !this.current(p.zone, p.structure)) {
        this.cancel('stale')
        return
      }
      if (!commit(this.source, p, this.original)) {
        this.cancel('stale')
        return
      }
    } catch (error) {
      this.cancel('error', error)
      return
    }
    this.close()
    this.source.opts.onEnd?.(p.drop)
  }

  private close() {
    this.released = true
    if (this.scope.active === this) delete this.scope.active
    this.stopScroll?.()
    this.listeners.abort()
    if ('pointerId' in this.first && this.source.el.hasPointerCapture(this.first.pointerId))
      this.source.el.releasePointerCapture(this.first.pointerId)
    if (this.focus?.isConnected) this.focus.focus({ preventScroll: true })
    this.preview?.remove()
    this.placeholder?.remove()
  }

  cancel(reason: DropReason, error?: unknown) {
    if (this.scope.active !== this) return
    if (reason === 'escape' && this.started && !this.released && 'pointerId' in this.first) {
      const id = this.first.pointerId
      const win = this.doc.defaultView
      if (win) {
        const timer = new AbortController()
        const opts = { signal: timer.signal, capture: true }
        const clear = () => timer.abort()
        win.addEventListener('pointerdown', clear, opts)
        win.addEventListener('pointercancel', clear, opts)
        win.addEventListener('blur', clear, { signal: timer.signal })
        win.addEventListener(
          'pointerup',
          (e) => {
            if (e.pointerId === id) {
              this.stopClick(e)
              clear()
            }
          },
          opts,
        )
      }
    }
    this.close()
    this.abort.abort()
    if (this.started || reason === 'error')
      this.source.opts.onCancel?.({ ...this.info, reason, error })
  }
}
