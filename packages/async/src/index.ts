export interface PreviewContext {
  /** Target and session identifier, supplied to schedule. */
  readonly key: string
  /** Monotonically increasing across every key in this queue. */
  readonly revision: number
  /** Pass through to cancellable fetches, decoders or workers. */
  readonly signal: AbortSignal
}
export type PreviewResult<T> = Pick<PreviewContext, 'key' | 'revision'> &
  (
    | { status: 'applied'; value: T }
    | { status: 'superseded' | 'cancelled' }
    | { status: 'failed'; error: unknown }
  )
export interface PreviewOptions<Input, Output> {
  /** Number of workers, including those that have yet to acknowledge cancellation. Default 1. */
  concurrency?: number
  /** Quiet time per key before starting work, in milliseconds. Default 0. */
  debounce?: number
  /** Minimum interval between starts across the queue, in milliseconds. Default 0. */
  throttle?: number
  /** Combine waiting inputs for the same key. A running job is never merged. */
  merge?: (waiting: Input, next: Input) => Input
  /** Synchronous commit after the final revision check. */
  apply?: (result: Output, context: PreviewContext) => void
  /** Release an obsolete resource, for example a closed-over ImageBitmap. */
  discard?: (result: Output, context: PreviewContext) => void
}
export interface PreviewQueue<Input, Output> {
  /** Queue the latest preview for a key. Obsolete requests resolve immediately. */
  schedule(input: Input, key?: string): Promise<PreviewResult<Output>>
  /** Abort a single key or all requests. Ignored signals still occupy their slot until completion. */
  cancel(key?: string): void
  /** Bypass timers for the current waiting job of one key or for all keys, then wait for that scope to drain. */
  flush(key?: string): Promise<void>
  /** Wait for one key or the whole queue, including cancelled workers that have not returned yet. */
  whenIdle(key?: string): Promise<void>
  /** Stop the queue permanently. Calling schedule afterwards resolves with cancelled. */
  destroy(): void
  /** Occupied worker slots. */
  readonly active: number
  /** Keys awaiting a slot or timer. */
  readonly pending: number
}
interface Job<Input, Output> {
  input: Input
  due: number
  committing?: boolean
  context: PreviewContext
  abort: AbortController
  resolve: (result: PreviewResult<Output>) => void
  obsolete?: 'superseded' | 'cancelled'
}

/** Coordinate preview work without rendering, persistence or network access. */
export function createPreviewQueue<Input, Output>(
  worker: (input: Input, context: PreviewContext) => PromiseLike<Output> | Output,
  options: PreviewOptions<Input, Output> = {},
): PreviewQueue<Input, Output> {
  type Task = Job<Input, Output>
  let revision = 0
  let disposed = false
  const concurrency = options.concurrency ?? 1
  if (!Number.isInteger(concurrency) || concurrency < 1)
    throw new RangeError('concurrency must be a positive integer')
  const running = new Set<Task>()
  // Each key owns at most one pending revision. Both collections keep insertion order.
  const waiting = new Map<string, Task>()
  const expedited = new Set<string>()
  function dequeue(key: string) {
    expedited.delete(key)
    waiting.delete(key)
  }
  const debounce = options.debounce ?? 0
  const throttle = options.throttle ?? 0
  for (const ms of [debounce, throttle])
    if (ms < 0 || !Number.isFinite(ms) || ms > 2147483647)
      throw new RangeError('delays must be in the range 0..2147483647 ms')
  let timer: ReturnType<typeof setTimeout> | undefined
  let last = -Infinity
  let preparing = 0
  const idle = new Map<string | undefined, (() => void)[]>()
  const changed = new Set<string>()
  function busy(key?: string) {
    if (key === undefined) return running.size > 0 || waiting.size > 0
    if (waiting.has(key)) return true
    for (const job of running) if (job.context.key === key) return true
    return false
  }
  function whenIdle(key?: string): Promise<void> {
    if (!busy(key)) return Promise.resolve()
    return new Promise((resolve) => {
      const group = idle.get(key)
      if (group) group.push(resolve)
      else idle.set(key, [resolve])
    })
  }
  function notify(key?: string) {
    const group = idle.get(key)
    if (!group || busy(key)) return
    idle.delete(key)
    for (const resolve of group) resolve()
  }
  function retire(job: Task, status: 'superseded' | 'cancelled') {
    if (job.obsolete || job.committing) return
    job.obsolete = status
    const { key, revision } = job.context
    changed.add(key)
    job.resolve({ key, revision, status })
    job.abort.abort()
  }
  async function run(job: Task) {
    const { key, revision } = job.context
    try {
      const value = await worker(job.input, job.context)
      if (job.obsolete) options.discard?.(value, job.context)
      else {
        job.committing = true
        options.apply?.(value, job.context)
        job.resolve({ key, revision, status: 'applied', value })
      }
    } catch (error) {
      if (!job.obsolete) job.resolve({ key, revision, status: 'failed', error })
    } finally {
      running.delete(job)
      changed.add(key)
      pump()
    }
  }
  function pump() {
    if (preparing) return
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    while (running.size < concurrency && waiting.size) {
      const urgent = expedited.values().next().value
      const key = urgent ?? waiting.keys().next().value
      if (key === undefined) break
      const next = waiting.get(key)
      if (!next) break
      const delay = Math.max(next.due, last + throttle) - Date.now()
      if (urgent === undefined && delay > 0) {
        timer = setTimeout(pump, delay)
        break
      }
      dequeue(key)
      last = Date.now()
      running.add(next)
      // The worker can throw before its first await or synchronously schedule another job.
      // Let this loop service the next slot instead of recursing from run's finally.
      preparing++
      void run(next)
      preparing--
    }
    // Re-entrant merges and abort handlers are finished. Check only affected keys.
    for (const key of changed) notify(key)
    changed.clear()
    notify()
  }
  function schedule(input: Input, key = 'default'): Promise<PreviewResult<Output>> {
    const abort = new AbortController()
    const context = { key, revision: ++revision, signal: abort.signal }
    if (disposed) return Promise.resolve({ key, revision, status: 'cancelled' })
    return new Promise((resolve) => {
      const previous = waiting.get(key)
      // Reserve the revision before any merge or abort callback can re-enter the queue.
      const job: Task = { input, context, abort, resolve, due: Date.now() + debounce }
      if (previous) dequeue(key)
      waiting.set(key, job)
      const stale = [...running].filter((other) => other.context.key === key)
      preparing++
      try {
        if (previous) retire(previous, 'superseded')
        for (const other of stale) retire(other, 'superseded')
        if (!job.obsolete && previous && options.merge)
          job.input = options.merge(previous.input, input)
      } catch (error) {
        if (waiting.get(key) === job) dequeue(key)
        changed.add(key)
        resolve({ key, revision: context.revision, status: 'failed', error })
      } finally {
        preparing--
        pump()
      }
    })
  }
  function flush(key?: string) {
    if (key === undefined) {
      for (const pending of waiting.keys()) expedited.add(pending)
    } else if (waiting.has(key)) expedited.add(key)
    pump()
    return whenIdle(key)
  }
  function cancel(key?: string) {
    const doomed: Task[] = []
    const collect = (job: Task) => {
      if (key === undefined || job.context.key === key) doomed.push(job)
    }
    if (key === undefined) {
      waiting.forEach(collect)
      waiting.clear()
      expedited.clear()
    } else {
      const pending = waiting.get(key)
      if (pending) doomed.push(pending)
      dequeue(key)
    }
    running.forEach(collect)
    for (const job of doomed) retire(job, 'cancelled')
    pump()
  }
  function destroy() {
    disposed = true
    cancel()
  }
  return {
    schedule,
    whenIdle,
    flush,
    cancel,
    destroy,
    get pending() {
      return waiting.size
    },
    get active() {
      return running.size
    },
  }
}
