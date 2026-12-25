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

test('flushing one key can delay a second key through the shared start interval', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1000 })
  const seen: number[] = []
  const queue = createPreviewQueue<number, number>(
    (value) => {
      seen.push(value)
      return value
    },
    { debounce: 80, throttle: 140, concurrency: 2 },
  )
  const slow = queue.schedule(1, 'background')
  const old = queue.schedule(2, 'foreground')
  const fresh = queue.schedule(3, 'foreground')
  await queue.flush('foreground')
  assert.deepEqual(seen, [3])
  assert.equal((await old).status, 'superseded')
  assert.equal((await fresh).status, 'applied')
  assert.equal(queue.pending, 1)
  await queue.whenIdle('foreground')
  await queue.flush('not-scheduled')
  t.mock.timers.tick(80)
  assert.deepEqual(seen, [3])
  t.mock.timers.tick(59)
  assert.deepEqual(seen, [3])
  t.mock.timers.tick(1)
  assert.equal((await slow).status, 'applied')
  await queue.whenIdle()
  assert.deepEqual(seen, [3, 1])
})

test('keyed waits observe real worker exit after cancellation, independently of other active keys', async () => {
  const finish = new Map<string, () => void>()
  const discarded: string[] = []
  const queue = createPreviewQueue<string, string>(
    (key) => new Promise((resolve) => finish.set(key, () => resolve(key))),
    {
      concurrency: 2,
      discard(value) {
        discarded.push(value)
      },
    },
  )
  const frame = queue.schedule('a', '')
  const tiles = queue.schedule('b', 'tiles')
  let firstIdle = false
  let allIdle = false
  const released = queue.whenIdle('').then(() => {
    firstIdle = true
  })
  const complete = queue.whenIdle().then(() => {
    allIdle = true
  })
  queue.cancel('')
  assert.equal((await frame).status, 'cancelled')
  assert.equal(firstIdle, false)
  assert.equal(queue.active, 2)
  finish.get('a')?.()
  await released
  assert.deepEqual(discarded, ['a'])
  assert.equal(queue.active, 1)
  assert.equal(allIdle, false)
  finish.get('b')?.()
  await complete
  assert.equal((await tiles).status, 'applied')
  assert.equal(queue.active, 0)
})

test('two targeted releases stay ordered behind a busy slot without starting a third debounced job', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 200 })
  let release = () => {}
  const seen: number[] = []
  const queue = createPreviewQueue<number, number>(
    (n) => {
      seen.push(n)
      return n === 0
        ? new Promise((resolve) => {
            release = () => resolve(n)
          })
        : n
    },
    { debounce: 200, throttle: 50 },
  )
  void queue.schedule(0, 'busy')
  const active = queue.flush('busy')
  void queue.schedule(1, 'later')
  void queue.schedule(2, 'second')
  void queue.schedule(3, 'first')
  const a = queue.flush('first')
  const b = queue.flush('second')
  const repeated = queue.flush('first')
  assert.deepEqual(seen, [0])
  assert.equal(queue.active, 1)
  release()
  await Promise.all([active, a, b, repeated])
  assert.deepEqual(seen, [0, 3, 2])
  const waiting = queue.whenIdle('later')
  queue.cancel('later')
  await waiting
  t.mock.timers.tick(250)
  assert.deepEqual(seen, [0, 3, 2])
  assert.equal(queue.pending, 0)
})

test('a later edit on the flushed key gets its own quiet period before keyed idle', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 500 })
  let resolveWork = () => {}
  const queue = createPreviewQueue<number, number>(
    (n) =>
      n === 1
        ? new Promise((resolve) => {
            resolveWork = () => resolve(1)
          })
        : n,
    { debounce: 100 },
  )
  const old = queue.schedule(1, 'panel')
  let idle = false
  const done = queue.flush('panel').then(() => {
    idle = true
  })
  const next = queue.schedule(2, 'panel')
  resolveWork()
  assert.equal((await old).status, 'superseded')
  t.mock.timers.tick(99)
  await Promise.resolve()
  assert.equal(idle, false)
  t.mock.timers.tick(1)
  await done
  assert.equal((await next).status, 'applied')
})

test('a burst of synchronous worker errors drains without losing a subsequent valid request', {
  timeout: 10000,
}, async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 0 })
  const queue = createPreviewQueue<number, number>(
    (value) => {
      if (value < 3000) throw new Error('unable to render')
      return value
    },
    { debounce: 100 },
  )
  const jobs = Array.from({ length: 3001 }, (_, n) => queue.schedule(n, String(n)))
  await queue.flush()
  const results = await Promise.all(jobs)
  assert.equal(results.filter((result) => result.status === 'failed').length, 3000)
  assert.equal(results.at(-1)?.status, 'applied')
  assert.equal(queue.pending + queue.active, 0)
})

test('many keyed waits resolve exactly once across replacements, cancelled releases and a final flush', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 0 })
  const started: number[] = []
  const idleKeys: string[] = []
  const queue = createPreviewQueue<number, number>(
    (n) => {
      started.push(n)
      return n
    },
    { debounce: 500, throttle: 400, concurrency: 3 },
  )
  const keys = Array.from({ length: 3000 }, (_, n) => (n ? String(n) : ''))
  const waits = keys.map((key, n) => {
    void queue.schedule(n, key)
    return queue.whenIdle(key).then(() => idleKeys.push(key))
  })
  const released = queue.flush('2000')
  void queue.flush('1000')
  void queue.flush('')
  void queue.flush('900')
  void queue.flush('500')
  void queue.schedule(4000, '900')
  queue.cancel('500')
  const all = queue.whenIdle()
  await Promise.all([...waits, all, released, queue.flush()])
  assert.deepEqual(started.slice(0, 4), [2000, 1000, 0, 1])
  assert.deepEqual(started.slice(-2), [2999, 4000])
  assert.equal(started.length, 2999)
  assert.equal(new Set(idleKeys).size, 3000)
  assert.equal(queue.active + queue.pending, 0)
})

test('keyed waiters settle if a merge callback fails without starting a replacement', async () => {
  const queue = createPreviewQueue<number, number>((n) => n, {
    debounce: 1000,
    merge: () => {
      throw Error('invalid inputs')
    },
  })
  const first = queue.schedule(1, 'panel')
  const keyed = queue.whenIdle('panel')
  const all = queue.whenIdle()
  const second = queue.schedule(2, 'panel')
  await Promise.all([keyed, all])
  assert.equal((await first).status, 'superseded')
  assert.equal((await second).status, 'failed')
})
