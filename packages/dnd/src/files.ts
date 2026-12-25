import type { Binding } from './types.ts'

/** File filtering and local drop notifications. */
export interface FileDropOptions {
  /** Ignore file drag events until enabled. Defaults to false. */
  disabled?: boolean
  /** Filter files locally on drop. Accepts all files by default. */
  accept?: (file: File) => boolean
  /** Called once with accepted files, only when at least one is accepted. */
  onFiles: (files: File[], event: DragEvent) => void
  /** Called once with rejected files, when any are rejected. */
  onReject?: (files: File[], event: DragEvent) => void
  /** File drag entering and leaving the element, including cancellation. */
  onActive?: (active: boolean) => void
}

/** Attach native file drop events. File contents are never read or transmitted. */
export function fileDrop(zone: HTMLElement, initial: FileDropOptions): Binding<FileDropOptions> {
  let options = { ...initial }
  let alive = true
  let events: AbortController | undefined
  let active = false
  function setActive(next: boolean) {
    if (next === active) return
    active = next
    options.onActive?.(active)
  }
  function handle(e: DragEvent) {
    const data = e.dataTransfer
    if (!data?.types.includes('Files')) return
    if (e.defaultPrevented) {
      if (e.type === 'drop') cancel()
      return
    }
    e.preventDefault()
    if (e.type !== 'drop') {
      data.dropEffect = 'copy'
      setActive(true)
      return
    }
    const accepted: File[] = [],
      rejected: File[] = []
    const current = events
    try {
      for (const file of data.files) {
        if (current !== events) return
        if (options.accept?.(file) === false) rejected.push(file)
        else accepted.push(file)
      }
    } finally {
      if (current === events) cancel()
    }
    if (current === events && rejected.length) options.onReject?.(rejected, e)
    if (current === events && accepted.length) options.onFiles(accepted, e)
  }
  function cancel() {
    setActive(false)
  }
  function unbind() {
    events?.abort()
    events = undefined
    cancel()
  }
  function bind() {
    if (!alive || options.disabled || events) return
    events = new AbortController()
    const opts = { signal: events.signal }
    zone.addEventListener('dragenter', handle, opts)
    zone.addEventListener('dragover', handle, opts)
    zone.addEventListener('drop', handle, opts)
    zone.addEventListener(
      'dragleave',
      (e) => {
        if (!zone.contains(e.relatedTarget as Node | null)) cancel()
      },
      opts,
    )
    zone.ownerDocument.defaultView?.addEventListener('blur', cancel, opts)
    zone.ownerDocument.addEventListener('dragend', cancel, opts)
  }
  bind()
  return {
    update(changes) {
      unbind()
      options = { ...options, ...changes }
      bind()
    },
    enable() {
      options.disabled = false
      bind()
    },
    disable() {
      options.disabled = true
      unbind()
    },
    cancel,
    destroy() {
      alive = false
      unbind()
    },
  }
}
