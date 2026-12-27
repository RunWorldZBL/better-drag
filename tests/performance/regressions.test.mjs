import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { checkBaseline } from '../../tools/performance/budgets.mjs'

const full = () => JSON.parse(readFileSync('reports/performance.json', 'utf8'))
test('regression checks use recorded observations even if every budget flag says passed', () => {
  checkBaseline(full())
  for (const mutate of [
    (p) => p.simulated[0].rounds.fill(24),
    (p) => (p.chrome.mouse[2].captureToBubbleMs.p95 = 2),
    (p) => p.chrome.react.additionalRenders++,
    (p) => p.chrome.memory.samples.at(-1).nodes++,
    (p) => (p.chrome.memory.samples.at(-1).heapBytes += 2 * 1024 * 1024),
    (p) => (p.chrome.frames[2].lateIntervals = 3),
    (p) => (p.chrome.bursts[2].meanMs = 0.6),
    (p) => (p.chrome.mouse[3].errorPx = 1),
    (p) => (p.compatibility[2].status = 'not installed'),
    (p) => (p.mode = 'quick'),
    (p) => (p.budgets = {}),
  ]) {
    const report = full()
    mutate(report)
    assert.throws(() => checkBaseline(report))
  }
})

test('live smoke tolerates a scheduler spike but fails sustained idle-listener cost', async () => {
  const { checkLive } = await import('../../tools/performance/budgets.mjs')
  const rows = ['drag', 'pan', 'list'].flatMap((kind) =>
    [1, 1000, 10000].map((count) => ({ kind, count, after: { p50: 0.2, p95: 40 } })),
  )
  checkLive(rows)
  for (const kind of ['drag', 'pan', 'list']) {
    const row = rows.find((r) => r.kind === kind && r.count === (kind === 'list' ? 1000 : 10000))
    row.after.p50 = 8
    assert.throws(() => checkLive(rows), /sustained/)
    row.after.p50 = 0.2
  }
  assert.throws(() => checkLive(rows.filter((r) => r.count !== 10000)))
})

test('release budgets reject slow tails and loss of the idle gesture improvement', async () => {
  const { checkPair } = await import('../../tools/performance/budgets.mjs')
  const before = { p95: 0.8 },
    after = { p95: 0.4 }
  checkPair({ kind: 'pan', count: 1000, before, after })
  assert.throws(() => checkPair({ kind: 'pan', count: 1000, before, after: { p95: 0.8 } }))
  assert.throws(() => checkPair({ kind: 'drag', count: 1, before, after: { p95: 1.1 } }))
  assert.throws(() =>
    checkPair({ kind: 'list', count: 10000, before: { p95: 5 }, after: { p95: 8 } }),
  )
  checkPair({ kind: 'virtual', count: 10000, before, after })
})

test('corrupted, partial and null measurements cannot silently become zero-cost observations', async () => {
  const { checkPair } = await import('../../tools/performance/budgets.mjs')
  for (const damage of [
    (r) => {
      r.chrome.mouse[2].errorPx = null
    },
    (r) => {
      r.simulated[0].maxErrorPx = null
    },
    (r) => {
      r.chrome.frames[2].lateIntervals = null
    },
    (r) => {
      r.chrome.memory.samples.splice(1, 5)
    },
    (r) => {
      r.chrome.memory.samples[3].heapBytes = null
    },
    (r) => {
      r.simulated[1].samples = 120000
    },
    (r) => {
      r.compatibility[0].version = '79.0.0'
    },
    (r) => {
      r.compatibility[1].version = ''
    },
  ]) {
    const report = full()
    damage(report)
    assert.throws(() => checkBaseline(report))
  }
  assert.throws(() =>
    checkPair({ kind: 'pan', count: 1000, before: { p95: 0 }, after: { p95: 0 } }),
  )
})

test('the 10k gesture speedup cannot hide slow setup, pointer release or cleanup', async () => {
  const { checkPair } = await import('../../tools/performance/budgets.mjs')
  const rounds = (ms) =>
    Array.from({ length: 4 }, () => ({ mountMs: ms, startMs: 0.3, releaseMs: ms, destroyMs: ms }))
  const pair = {
    kind: 'pan',
    count: 10000,
    before: { p95: 5, rounds: rounds(20) },
    after: { p95: 0.2, rounds: rounds(2) },
  }
  checkPair(pair)
  for (const key of ['mountMs', 'releaseMs', 'destroyMs']) {
    const bad = structuredClone(pair)
    for (const row of bad.after.rounds) row[key] = 18
    assert.throws(() => checkPair(bad), new RegExp(key))
  }
})
