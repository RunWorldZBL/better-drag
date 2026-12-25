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
  flush?: boolean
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
  const waiting: Task[] = []
  const debounce = options.debounce ?? 0
  const throttle = options.throttle ?? 0
  for (const ms of [debounce, throttle])
    if (ms < 0 || !Number.isFinite(ms) || ms > 2147483647)
      throw new RangeError('delays must be in the range 0..2147483647 ms')
  let timer: ReturnType<typeof setTimeout> | undefined
  let last = -Infinity
  let preparing = 0
  const idle = new Map<() => void, string | undefined>()
  function busy(key?: string) {
    if (key === undefined) return running.size > 0 || waiting.length > 0
    for (const task of running) if (task.context.key === key) return true
    return waiting.some((task) => task.context.key === key)
  }
  function whenIdle(key?: string): Promise<void> {
    if (!busy(key)) return Promise.resolve()
    return new Promise((resolve) => idle.set(resolve, key))
  }
  function retire(job: Task, status: 'superseded' | 'cancelled') {
    if (job.obsolete || job.committing) return
    job.obsolete = status
    const { key, revision } = job.context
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
      pump()
    }
  }
  function pump() {
    if (preparing) return
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
    while (running.size < concurrency && waiting.length) {
      const first = waiting[0]
      if (!first) break
      const delay = Math.max(first.due, last + throttle) - Date.now()
      if (!first.flush && delay > 0) {
        timer = setTimeout(pump, delay)
        break
      }
      const next = waiting.shift()
      if (!next || next.obsolete) continue
      last = Date.now()
      running.add(next)
      // The worker can throw before its first await or synchronously schedule another job.
      // Let this loop service the next slot instead of recursing from run's finally.
      preparing++
      void run(next)
      preparing--
    }
    for (const [done, key] of idle) {
      if (busy(key)) continue
      idle.delete(done)
      done()
    }
  }
  function schedule(input: Input, key = 'default'): Promise<PreviewResult<Output>> {
    const abort = new AbortController()
    const context = { key, revision: ++revision, signal: abort.signal }
    if (disposed) return Promise.resolve({ key, revision, status: 'cancelled' })
    return new Promise((resolve) => {
      const index = waiting.findIndex((job) => job.context.key === key)
      const previous = waiting[index]
      // Reserve the revision before any merge or abort callback can re-enter the queue.
      const job: Task = { input, context, abort, resolve, due: Date.now() + debounce }
      if (previous) waiting.splice(index, 1)
      waiting.push(job)
      const stale = [...running].filter((other) => other.context.key === key)
      preparing++
      try {
        if (previous) retire(previous, 'superseded')
        for (const other of stale) retire(other, 'superseded')
        if (!job.obsolete && previous && options.merge)
          job.input = options.merge(previous.input, input)
      } catch (error) {
        const slot = waiting.indexOf(job)
        if (slot >= 0) waiting.splice(slot, 1)
        resolve({ key, revision: context.revision, status: 'failed', error })
      } finally {
        preparing--
        pump()
      }
    })
  }
  function flush(key?: string) {
    if (key === undefined) {
      for (const job of waiting) job.flush = true
    } else {
      const index = waiting.findIndex((job) => job.context.key === key)
      const job = waiting[index]
      if (job && !job.flush) {
        // Keep earlier flush requests in order. A different key's debounce cannot block this one.
        const first = waiting.findIndex((other) => !other.flush)
        job.flush = true
        if (first < index) {
          waiting.splice(index, 1)
          waiting.splice(first, 0, job)
        }
      }
    }
    pump()
    return whenIdle(key)
  }
  function cancel(key?: string) {
    const matches = (job: Task) => key === undefined || job.context.key === key
    const doomed = [...waiting, ...running].filter(matches)
    for (let i = waiting.length - 1; i >= 0; i--) {
      const entry = waiting[i]
      if (entry && matches(entry)) waiting.splice(i, 1)
    }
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
      return waiting.length
    },
    get active() {
      return running.size
    },
  }
}
