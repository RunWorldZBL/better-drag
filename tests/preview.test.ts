import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createPreviewQueue } from '../packages/async/src/index.ts'

test('a late preview cannot overwrite the latest frame, even when the worker ignores cancellation', async () => {
  const pending = new Map<number, (value: string) => void>()
  const applied: string[] = []
  const discarded: string[] = []
  const signals: AbortSignal[] = []
  const queue = createPreviewQueue<number, string>(
    (id, context) => {
      signals.push(context.signal)
      return new Promise((resolve) => pending.set(id, resolve))
    },
    {
      concurrency: 2,
      apply: (value) => applied.push(value),
      discard: (value) => discarded.push(value),
    },
  )
  const old = queue.schedule(1, 'canvas')
  const recent = queue.schedule(2, 'canvas')
  assert.equal(signals[0]?.aborted, true)
  pending.get(2)?.('current')
  assert.equal((await recent).status, 'applied')
  pending.get(1)?.('stale')
  assert.equal((await old).status, 'superseded')
  await queue.whenIdle()
  assert.deepEqual(applied, ['current'])
  assert.deepEqual(discarded, ['stale'])
  assert.equal(queue.active, 0)
})

test('a trailing merge is bounded by concurrency and flush starts a final preview without waiting', async () => {
  const frames: number[] = []
  const queue = createPreviewQueue<number, number>((x) => x, {
    debounce: 60000,
    throttle: 60000,
    merge: (a, b) => a + b,
    apply: (x) => frames.push(x),
  })
  const one = queue.schedule(2)
  const two = queue.schedule(3)
  const other = queue.schedule(7, 'other')
  assert.equal(queue.pending, 2)
  assert.equal(queue.active, 0)
  await queue.flush()
  assert.deepEqual(frames, [5, 7])
  assert.deepEqual(
    (await Promise.all([one, two, other])).map((r) => r.status),
    ['superseded', 'applied', 'applied'],
  )
})

test('cancellation retains a slot until real work stops, failures are reported and destruction is terminal', async () => {
  let finish: () => void = () => {}
  const seen: number[] = []
  const queue = createPreviewQueue<number, number>((n) => {
    seen.push(n)
    if (n === 3) throw new Error('decode')
    return new Promise((resolve) => {
      finish = () => resolve(n)
    })
  })
  const first = queue.schedule(1, 'A')
  const second = queue.schedule(2, 'B')
  queue.cancel('A')
  assert.equal((await first).status, 'cancelled')
  assert.deepEqual(seen, [1])
  assert.equal(queue.active, 1)
  finish()
  await Promise.resolve()
  assert.deepEqual(seen, [1, 2])
  finish()
  assert.equal((await second).status, 'applied')
  assert.equal((await queue.schedule(3, 'C')).status, 'failed')
  queue.destroy()
  assert.equal((await queue.schedule(4)).status, 'cancelled')
  assert.deepEqual(seen, [1, 2, 3])
  await queue.whenIdle()
})

test('debounce uses a trailing edge, throttling spaces actual starts and cancel clears the trailing timer', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 500 })
  const starts: number[] = []
  const queue = createPreviewQueue<number, number>(
    (input) => {
      starts.push(Date.now())
      return input
    },
    { debounce: 10, throttle: 25 },
  )
  const first = queue.schedule(1)
  t.mock.timers.tick(7)
  const second = queue.schedule(2)
  assert.equal((await first).status, 'superseded')
  t.mock.timers.tick(9)
  assert.deepEqual(starts, [])
  t.mock.timers.tick(1)
  assert.equal((await second).status, 'applied')
  const third = queue.schedule(3)
  t.mock.timers.tick(24)
  assert.deepEqual(starts, [517])
  t.mock.timers.tick(1)
  assert.equal((await third).status, 'applied')
  const last = queue.schedule(4)
  queue.destroy()
  t.mock.timers.tick(60)
  assert.deepEqual(starts, [517, 542])
  assert.equal((await last).status, 'cancelled')
  await queue.whenIdle()
})

test('apply can enqueue the next preview without changing the successful commit', async () => {
  const applied: number[] = []
  const queue = createPreviewQueue<number, number>((value) => value, {
    apply(value) {
      applied.push(value)
      if (value === 1) void queue.schedule(2)
    },
  })
  const first = await queue.schedule(1)
  await queue.whenIdle()
  assert.deepEqual(applied, [1, 2])
  assert.equal(first.status, 'applied')
})

test('destroying inside merge settles both promises and does not resurrect a waiting job', async () => {
  const applied: number[] = []
  const queue = createPreviewQueue<number, number>((value) => value, {
    debounce: 5000,
    merge(_, next) {
      queue.destroy()
      return next
    },
    apply: (value) => applied.push(value),
  })
  const a = queue.schedule(1)
  const b = queue.schedule(2)
  await queue.flush()
  assert.deepEqual(applied, [])
  assert.ok(['superseded', 'cancelled'].includes((await a).status))
  assert.equal((await b).status, 'cancelled')
  assert.equal(queue.pending, 0)
})

test('nested scheduling in a merge keeps the latest job, even across a flush', async () => {
  const applied: number[] = []
  const queue = createPreviewQueue<number, number>((value) => value, {
    debounce: 5000,
    merge(_, next) {
      if (next === 2) {
        void queue.schedule(3).then((result) => {
          status = result.status
        })
        void queue.flush()
      }
      return next
    },
    apply: (value) => applied.push(value),
  })
  let status = ''
  const first = queue.schedule(1)
  const second = queue.schedule(2)
  await queue.flush()
  assert.deepEqual(applied, [3])
  assert.equal((await first).status, 'superseded')
  assert.equal((await second).status, 'superseded')
  assert.equal(status, 'applied')
})

test('merge failures report an error for that revision and allow later scheduling', async () => {
  const queue = createPreviewQueue<number, number>((value) => value, {
    debounce: 5000,
    merge() {
      throw new Error('Invalid data')
    },
  })
  const old = queue.schedule(1)
  const failed = queue.schedule(2)
  await queue.flush()
  assert.equal((await failed).status, 'failed')
  assert.equal((await old).status, 'superseded')
  const next = queue.schedule(3)
  await queue.flush()
  assert.equal((await next).status, 'applied')
})
