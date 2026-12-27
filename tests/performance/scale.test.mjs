import assert from 'node:assert/strict'
import test from 'node:test'
import { summarize } from '../../tools/performance/scale.mjs'

test('scale percentiles pool the move samples, retaining slow tails and timer zeros', () => {
  const rounds = [
    { work: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] },
    { work: [0, 1, 2, 3, 4, 5, 6, 7, 8, 100] },
  ]
  assert.deepEqual(summarize(rounds), { samples: 20, p50: 4, p95: 9, p99: 100 })
  for (const work of [[], [1, -1], [Infinity], [NaN]]) assert.throws(() => summarize([{ work }]))
})

test('a correct last gap cannot hide a missed move, wrong target or earlier bad insertion', async () => {
  const { validateTrial } = await import('../../tools/performance/scale.mjs')
  const trace = {
    work: [1, 1, 1, 1],
    positions: [11, 17, 11, 5],
    drop: 5,
    target: 1,
    stale: 0,
    startMs: 0,
    mountMs: 1,
    destroyMs: 1,
  }
  const cross = { kind: 'cross', count: 1000 }
  validateTrial(cross, 4, trace)
  for (const patch of [
    { positions: [11, 11, 11, 5] },
    { work: [1, 1, 1] },
    { drop: 4 },
    { target: 0 },
    { stale: 1 },
  ])
    assert.throws(() => validateTrial(cross, 4, { ...trace, ...patch }))
})

test('quick scale smoke measures real browser input for all public paths', async () => {
  const { benchmark } = await import('../../tools/performance/scale-run.mjs')
  const report = await benchmark({ quick: true })
  assert.equal(report.mode, 'quick')
  assert.equal(report.scenarios.length, 15)
  for (const { before, after } of report.scenarios) {
    assert.equal(before, undefined)
    assert.equal(after.samples, 12)
    assert.equal(after.rounds.length, 1)
    assert.equal(after.rounds[0].positions.length, 12)
    assert.ok(after.p99 >= after.p95)
  }
})
