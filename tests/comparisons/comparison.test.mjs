import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { verify } from './report.mjs'
import { measure } from './run.mjs'

let report
before(async () => {
  report = await measure({ quick: true, baseline: '.' })
})

test('three independent bindings follow every mouse point and settle at the same offset', async () => {
  verify(report)
  const runs = report.runs.filter((run) => run.scenario === 'continuous')
  assert.deepEqual(runs.map((run) => run.implementation).sort(), [
    '@use-gesture/vanilla',
    'baseline',
    'candidate',
    'interactjs',
  ])
  for (const run of runs) {
    assert.deepEqual(run.endpoint, [240, 120])
    assert.equal(run.samples.length, 12)
    assert.equal(run.maxError, 0)
  }
})

test('the baseline and candidate share workloads including direction reversals, grid and CPU throttling', async () => {
  verify(report)
  assert.equal(report.runs.length, 18)
  for (const name of ['baseline', 'candidate', 'interactjs', '@use-gesture/vanilla']) {
    const byName = report.runs.filter((run) => run.implementation === name)
    const reverse = byName.find((run) => run.scenario === 'reverse')
    assert.equal(reverse.samples[1].input[0] < reverse.samples[0].input[0], true)
    assert.equal(byName.find((run) => run.scenario === 'grid').cells, 1200)
    assert.equal(byName.find((run) => run.scenario === 'throttled').cpuRate, 4)
  }
})

test('two contacts double the scale in the separate Better Drag pinch task', async () => {
  const pinch = report.runs.filter((run) => run.scenario === 'pinch')
  assert.deepEqual(
    pinch.map((run) => run.implementation),
    ['baseline', 'candidate'],
  )
  assert.equal(pinch[0].endpoint, 2)
  assert.equal(pinch[0].contacts, 2)
  verify(report)
})

test('auditable samples, endpoints and nearest-rank summaries are required', () => {
  const group = report.summary.find(
    (row) => row.scenario === 'continuous' && row.implementation === 'interactjs',
  )
  const times = report.runs
    .find((run) => run.scenario === 'continuous' && run.implementation === 'interactjs')
    .samples.map((s) => s.ms)
    .sort((a, b) => a - b)
  assert.deepEqual(
    [group.samples, group.p50, group.p95, group.p99],
    [12, times[5], times[11], times[11]],
  )
  for (const corrupt of [
    (r) => r.runs.pop(),
    (r) => (r.runs[0].releaseEvents[0].pointerType = 'mouse'),
    (r) => (r.runs[0].releaseEvents[0].moves = 11),
    (r) => (r.runs[0].releaseEvents[0].writes = 11),
    (r) => (r.runs.at(-1).releaseEvents[0].type = 'outside'),
    (r) => (r.runs[0].samples[1].atMs = -1),
    (r) => (r.runs[0].samples[1].trusted = false),
    (r) => (r.runs[0].samples[1].output = String(r.runs[0].samples[1].output)),
    (r) => r.runs.at(-1).samples.pop(),
    (r) => (r.runs.at(-1).endpoint = [240, 119]),
    (r) => (r.runs[0].samples[1].ms = -1),
    (r) => (r.summary[0].p99 += 1),
    (r) => (r.subjects.interactjs.version = '0.0.0'),
    (r) => (r.subjects.candidate.sourceDigest = '0'.repeat(64)),
  ]) {
    const broken = structuredClone(report)
    corrupt(broken)
    assert.throws(() => verify(broken))
  }
})
