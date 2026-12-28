import assert from 'node:assert/strict'
import { before, test } from 'node:test'
import { type ComparisonReport, verify } from './report.ts'
import { measure } from './run.ts'

let report: ComparisonReport
before(async () => {
  const result = await measure({ quick: true, baseline: '.' })
  verify(result)
  report = result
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
    assert.ok(reverse?.samples[0] && reverse.samples[1])
    assert.equal(reverse.samples[1].input[0] < reverse.samples[0].input[0], true)
    assert.equal(byName.find((run) => run.scenario === 'grid')?.cells, 1200)
    assert.equal(byName.find((run) => run.scenario === 'throttled')?.cpuRate, 4)
  }
})

test('two contacts double the scale in the separate Better Drag pinch task', async () => {
  const pinch = report.runs.filter((run) => run.scenario === 'pinch')
  assert.deepEqual(
    pinch.map((run) => run.implementation),
    ['baseline', 'candidate'],
  )
  assert.equal(pinch[0]?.endpoint, 2)
  assert.equal(pinch[0]?.contacts, 2)
  verify(report)
})

test('auditable samples, endpoints and nearest-rank summaries are required', () => {
  const group = report.summary.find(
    (row) => row.scenario === 'continuous' && row.implementation === 'interactjs',
  )
  const run = report.runs.find(
    (run) => run.scenario === 'continuous' && run.implementation === 'interactjs',
  )
  assert.ok(group && run)
  const times = run.samples.map((s) => s.ms).sort((a, b) => a - b)
  assert.deepEqual(
    [group.samples, group.p50, group.p95, group.p99],
    [12, times[5], times[11], times[11]],
  )
  function entries(r: ComparisonReport) {
    const first = r.runs[0]
    const last = r.runs.at(-1)
    const firstRelease = first?.releaseEvents?.[0]
    const lastRelease = last?.releaseEvents?.[0]
    const sample = first?.samples[1]
    const row = r.summary[0]
    assert.ok(firstRelease && last && lastRelease && sample && row && row.p99 !== null)
    return { firstRelease, lastRelease, sample, last, row, p99: row.p99, ...r }
  }
  const mutations: ((data: ReturnType<typeof entries>) => void)[] = [
    (r) => r.runs.pop(),
    (r) => (r.firstRelease.pointerType = 'mouse'),
    (r) => (r.firstRelease.moves = 11),
    (r) => (r.firstRelease.writes = 11),
    (r) => (r.lastRelease.type = 'outside'),
    (r) => (r.sample.atMs = -1),
    (r) => (r.sample.trusted = false),
    (r) => Object.assign(r.sample, { output: String(r.sample.output) }),
    (r) => r.last.samples.pop(),
    (r) => (r.last.endpoint = [240, 119]),
    (r) => (r.sample.ms = -1),
    (r) => (r.row.p99 = r.p99 + 1),
    (r) => (r.subjects.interactjs.version = '0.0.0'),
    (r) => (r.subjects.candidate.sourceDigest = '0'.repeat(64)),
  ]
  for (const corrupt of mutations) {
    const broken = structuredClone(report)
    corrupt(entries(broken))
    assert.throws(() => verify(broken))
  }
})

test('an explicit historical method digest applies only to that verification', () => {
  const expected = '0'.repeat(64)
  const archived = { ...report, methodDigest: expected }
  assert.throws(() => verify(archived))
  verify(archived, '.', expected)
  assert.throws(() => verify(archived))
  assert.throws(() => verify(report, '.', expected))
  assert.throws(() => verify({ ...archived, runs: [] }, '.', expected))
})
