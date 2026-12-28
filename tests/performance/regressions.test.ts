import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { type BaselineReport, checkBaseline } from '../../tools/performance/budgets.ts'

type Mutation = (report: BaselineReport) => void
function memorySample(p: BaselineReport, index: number) {
  const sample = p.chrome.memory.samples.at(index)
  assert.ok(sample)
  return sample
}

const full = (): BaselineReport => JSON.parse(readFileSync('reports/performance.json', 'utf8'))
test('regression checks use recorded observations even if every budget flag says passed', () => {
  checkBaseline(full())
  for (const mutate of [
    (p) => p.simulated[0].rounds.fill(24),
    (p) => (p.chrome.mouse[2].captureToBubbleMs.p95 = 2),
    (p) => p.chrome.react.additionalRenders++,
    (p) => memorySample(p, -1).nodes++,
    (p) => (memorySample(p, -1).heapBytes += 2 * 1024 * 1024),
    (p) => (p.chrome.frames[2].lateIntervals = 3),
    (p) => (p.chrome.bursts[2].meanMs = 0.6),
    (p) => (p.chrome.mouse[3].errorPx = 1),
    (p) => (p.compatibility[2].status = 'not installed'),
    (p) => (p.mode = 'quick'),
    (p) => (p.budgets = {}),
  ] satisfies Mutation[]) {
    const report = full()
    mutate(report)
    assert.throws(() => checkBaseline(report))
  }
})

test('benchmark timing summaries must be ordered and consistent with their workload', () => {
  for (const change of [
    (p) => (p.recordedAt = '1'),
    (p) => (p.environment.deviceClass = 'phone'),
    (p) => Object.assign(p.chrome.mouse[2], { mountMs: null }),
    (p) => (p.chrome.mouse[0].updates = 120),
    (p) => (p.chrome.mouse[2].captureToBubbleMs.median = 100),
    (p) => Object.assign(p.chrome.mouse[3].timeToBubbleMs, { max: null }),
    (p) => (p.chrome.react.captureToBubbleMs.max = -1),
    (p) => Object.assign(p.chrome.frames[0].intervalMs, { p95: null }),
    (p) => (p.chrome.frames[1].hz = 0.1),
    (p) => {
      p.chrome.frames[1].intervalMs.max = p.chrome.frames[0].intervalMs.median * 2
      p.chrome.frames[1].lateIntervals = 0
    },
    (p) => (p.chrome.bursts[2].dispatchMs.max = 10000),
    (p) => Object.assign(p.chrome.bursts[0].dispatchMs, { max: null }),
    (p) => (p.chrome.bursts[2].dispatchMs = { median: 0, p95: 0, max: 0 }),
  ] satisfies Mutation[]) {
    const report = full()
    change(report)
    assert.throws(() => checkBaseline(report), change.toString())
  }
})

test('live smoke tolerates a scheduler spike but fails sustained idle-listener cost', async () => {
  const { checkLive } = await import('../../tools/performance/budgets.ts')
  const rows = (['drag', 'pan', 'list'] as const).flatMap((kind) =>
    [1, 1000, 10000].map((count) => ({ kind, count, after: { p50: 0.2, p95: 40 } })),
  )
  checkLive(rows)
  for (const kind of ['drag', 'pan', 'list']) {
    const row = rows.find((r) => r.kind === kind && r.count === (kind === 'list' ? 1000 : 10000))
    assert.ok(row)
    row.after.p50 = 8
    assert.throws(() => checkLive(rows), /sustained/)
    row.after.p50 = 0.2
  }
  assert.throws(() => checkLive(rows.filter((r) => r.count !== 10000)))
})

test('release budgets reject slow tails and loss of the idle gesture improvement', async () => {
  const { checkPair } = await import('../../tools/performance/budgets.ts')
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
  const { checkPair } = await import('../../tools/performance/budgets.ts')
  for (const damage of [
    (r) => {
      Object.assign(r.chrome.mouse[2], { errorPx: null })
    },
    (r) => {
      Object.assign(r.simulated[0], { maxErrorPx: null })
    },
    (r) => {
      Object.assign(r.chrome.frames[2], { lateIntervals: null })
    },
    (r) => {
      r.chrome.memory.samples.splice(1, 5)
    },
    (r) => {
      Object.assign(memorySample(r, 3), { heapBytes: null })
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
  ] satisfies Mutation[]) {
    const report = full()
    damage(report)
    assert.throws(() => checkBaseline(report))
  }
  assert.throws(() =>
    checkPair({ kind: 'pan', count: 1000, before: { p95: 0 }, after: { p95: 0 } }),
  )
})

test('large pan moves retain the measured dev.3 gain without another 25% cut each release', async () => {
  const { checkPair } = await import('../../tools/performance/budgets.ts')
  for (const count of [1000, 10000]) {
    const compare = (baseline: number, candidate: number) =>
      checkPair({ kind: 'pan', count, before: { p95: baseline }, after: { p95: candidate } })
    compare(0.2, 0.2)
    compare(0.2, 0.4)
    assert.throws(() => compare(0.2, 0))
    assert.throws(() => compare(0.1, 0.4))
    assert.throws(() => compare(1, 0.5))
  }
})
