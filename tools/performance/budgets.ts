import assert from 'node:assert/strict'

import type { Environment } from './runtime.ts'
import type { ScaleCase, ScalePair, ScaleResult } from './scale.ts'

type Distribution = { median: number; p95: number; max: number }
type Observation = {
  scenario: string
  count: number
  steps: number
  trustedSamples: number
  mountMs: number
  timeToBubbleMs: Distribution
  captureToBubbleMs: Distribution
  errorPx: number
  additionalRenders: number
  updates: number
}
type Frame = {
  scenario: string
  intervals: number
  hz: number
  intervalMs: Distribution
  lateIntervals: number
}
type Burst = { scenario: string; samples: number; dispatchMs: Distribution; meanMs: number }
type MemorySample = { cycles: number; heapBytes: number; listeners: number; nodes: number }
type Simulation = {
  hz: number
  samples: number
  maxErrorPx: number
  movesPerSecond: number
  rounds: number[]
}
type Compatibility = {
  engine: string
  version: string
  status: string
  mouseErrorPx: number
  escapeRestore: boolean
  keyboardStepPx: number
  emulatedTouchTap: boolean
}
export type BaselineReport = {
  mode: 'full' | 'quick'
  recordedAt: string
  sourceDigest: string
  environment: Omit<Environment, 'chrome'> & { deviceClass: string; viewport: number[] }
  simulated: [Simulation, Simulation]
  compatibility: [Compatibility, Compatibility, Compatibility]
  chrome: {
    version: string
    frames: [Frame, Frame, Frame]
    bursts: [Burst, Burst, Burst]
    mouse: [Observation, Observation, Observation, Observation]
    react: Observation
    memory: {
      cycles: number
      samples: MemorySample[]
      heapDeltaBytes: number
      listenerDelta: number
      nodeDelta: number
    }
  }
  budgets: Record<string, boolean>
}

// A local run may lack optional browsers. The release baseline above requires
// all three engine observations and the complete ordered sample sets.
export type BenchmarkReport = Omit<BaselineReport, 'simulated' | 'compatibility' | 'chrome'> & {
  simulated: Simulation[]
  compatibility: (Compatibility | { engine: string; status: 'not installed' })[]
  chrome: Omit<BaselineReport['chrome'], 'frames' | 'bursts' | 'mouse'> & {
    frames: Frame[]
    bursts: Burst[]
    mouse: Observation[]
  }
}

const within = (x: number, max: number) => Number.isFinite(x) && x >= 0 && x <= max

export function timestamp(value: string) {
  const ms = Date.parse(value)
  assert.ok(Number.isFinite(ms))
  assert.equal(new Date(ms).toISOString(), value)
  return ms
}

function checkDistribution(
  { median, p95, max }: Distribution,
  count?: number,
  lowMean?: number,
  highMean = lowMean,
) {
  assert.ok(Number.isFinite(max) && within(p95, max) && within(median, p95))
  if (lowMean === undefined) return
  assert.ok(count && highMean !== undefined)
  // For 120 frames and 10,000 dispatches the nearest ranks split the
  // observations into 50%, 45% and 5%. Allow for rounded milliseconds.
  assert.ok(lowMean <= 0.5 * median + 0.45 * p95 + 0.05 * max + 0.001)
  assert.ok(highMean >= 0.45 * median + 0.05 * p95 + max / count - 0.001)
}

// Independent of the stored 'passed' flags. A partial run may help investigate
// a problem locally, but it cannot become a release baseline.
export function checkBaseline(report: BaselineReport) {
  assert.equal(report.mode, 'full')
  timestamp(report.recordedAt)
  assert.equal(report.environment.deviceClass, 'desktop')
  assert.equal(report.environment.headless, true)
  assert.deepEqual(report.environment.viewport, [900, 600])
  assert.deepEqual(
    report.compatibility.map((r) => r.engine),
    ['chromium', 'firefox', 'webkit'],
  )
  for (const row of report.compatibility) {
    assert.equal(row.status, 'passed')
    assert.match(row.version, /^\d+\.\d+/)
    if (row.engine === 'chromium') assert.equal(row.version, report.chrome.version)
    assert.equal(row.escapeRestore, true)
    assert.equal(row.keyboardStepPx, 10)
    assert.equal(row.emulatedTouchTap, true)
    assert.equal(row.mouseErrorPx, 0)
  }
  const { mouse, frames, bursts, memory, react } = report.chrome
  assert.deepEqual(
    report.simulated.map((r) => r.hz),
    [60, 120],
  )
  for (const row of report.simulated) {
    assert.equal(row.rounds.length, 5)
    assert.equal(row.samples, row.hz * 400 * row.rounds.length)
    assert.equal(row.movesPerSecond, [...row.rounds].sort((a, b) => a - b)[2])
    assert.ok(row.rounds.every((n) => Number.isSafeInteger(n) && n > 0))
  }
  const first = memory.samples[0]
  const last = memory.samples.at(-1)
  assert.ok(first && last)
  const diff = (key: keyof MemorySample) => last[key] - first[key]
  assert.equal(memory.cycles, 15000)
  assert.equal(memory.samples.length, 11)
  for (const [index, row] of memory.samples.entries()) {
    assert.equal(row.cycles, 1500 * index)
    for (const n of [row.nodes, row.listeners, row.heapBytes])
      assert.ok(Number.isSafeInteger(n) && n > 0)
  }
  assert.equal(memory.heapDeltaBytes, diff('heapBytes'))
  assert.equal(memory.listenerDelta, diff('listeners'))
  assert.equal(memory.nodeDelta, diff('nodes'))
  const observations = [...mouse, react]
  assert.deepEqual(
    observations.map((m) => m.scenario),
    ['blank', 'native', 'drag', 'many', 'react'],
  )
  assert.deepEqual(
    observations.map((m) => m.count),
    [1, 1, 1, 1000, 1],
  )
  for (const m of observations) {
    assert.equal(m.steps, 120)
    assert.equal(m.trustedSamples, 120)
    assert.ok(Number.isFinite(m.mountMs) && m.mountMs >= 0)
    checkDistribution(m.timeToBubbleMs)
    checkDistribution(m.captureToBubbleMs)
    if (m.scenario !== 'react') {
      assert.equal(m.additionalRenders, 0)
      assert.equal(m.updates, 0)
    }
  }
  const controls = ['blank', 'native', 'drag']
  assert.deepEqual(
    frames.map((f) => f.scenario),
    controls,
  )
  assert.deepEqual(
    bursts.map((b) => b.scenario),
    controls,
  )
  const lateThreshold = frames[0].intervalMs.median * 1.5
  for (const frame of frames) {
    assert.equal(frame.intervals, 120)
    assert.ok(Number.isInteger(frame.lateIntervals) && within(frame.lateIntervals, frame.intervals))
    assert.ok(Number.isFinite(frame.hz) && frame.hz > 0)
    // The report rounds Hz to two decimals before we recover mean frame time.
    checkDistribution(
      frame.intervalMs,
      frame.intervals,
      1000 / (frame.hz + 0.005),
      1000 / (frame.hz - 0.005),
    )
    const onTime = frame.intervals - frame.lateIntervals
    for (const [rank, key] of [
      [60, 'median'],
      [114, 'p95'],
      [120, 'max'],
    ] as const) {
      const time = frame.intervalMs[key]
      assert.ok(rank <= onTime ? time <= lateThreshold + 0.001 : time >= lateThreshold - 0.001)
    }
  }
  for (const burst of bursts) checkDistribution(burst.dispatchMs, burst.samples, burst.meanMs)
  const budgets = {
    coreThroughput: report.simulated.every((r) => r.movesPerSecond >= 12000),
    position:
      report.simulated.every(
        (r) => Number.isFinite(r.maxErrorPx) && r.maxErrorPx >= 0 && r.maxErrorPx < 1e-6,
      ) &&
      observations.every((r) => Number.isFinite(r.errorPx) && r.errorPx >= 0 && r.errorPx < 0.01),
    mouseWork: observations.every((r) => within(r.captureToBubbleMs.p95, 1)),
    burstWork: bursts.every((r) => r.samples === 10000 && within(r.meanMs, 0.5)),
    framePacing:
      frames[2].intervals === 120 && within(frames[2].lateIntervals / frames[2].intervals, 0.02),
    heapGrowth: memory.heapDeltaBytes <= 1024 * 1024,
    listeners: memory.listenerDelta <= 0,
    nodes: memory.nodeDelta <= 0,
    react: react.additionalRenders === 0 && react.updates === 120,
  }
  assert.deepEqual(report.budgets, budgets)
  for (const [name, result] of Object.entries(budgets))
    assert.ok(result, `Failed baseline budget: ${name}`)
}

// Twelve live events per path on a shared runner. Fail sustained slowdowns,
// not the slowest single event. The stored 384-move comparison is stricter.
export function checkLive(scenarios: (ScaleCase & { after: { p50: number } })[]) {
  for (const [kind, count, limit] of [
    ['drag', 10000, 1],
    ['pan', 1000, 1],
    ['pan', 10000, 1.5],
    ['list', 1000, 3],
  ] as const) {
    const row = scenarios.find((r) => r.kind === kind && r.count === count)
    assert.ok(
      row && within(row.after.p50, limit),
      `${kind} × ${count} sustained median over ${limit} ms or missing`,
    )
  }
}

type PairedTiming = { count: number; before: { p95: number }; after: { p95: number } }
const pairedLimit = (ms: number) => ms * 1.1 + 0.2

// Keep the 1 ms interaction ceiling for ordinary paths. The explicitly
// unwindowed 10k-row stress case is checked against its own paired baseline.
export function checkPair({ kind, count, before, after }: ScaleCase & PairedTiming) {
  const id = `${kind} × ${count}`
  if (kind !== 'list' || count < 10000) assert.ok(within(after.p95, 1), `${id} P95 > 1 ms`)
  assert.ok(within(after.p95, pairedLimit(before.p95)), `${id} paired P95 regressed`)
  if (kind === 'pan' && count >= 1000) {
    // Both large pans measured 0.2 ms at d137f3b. Keep that independent
    // reference even when a slower paired run would loosen the allowance.
    assert.ok(
      before.p95 > 0 && after.p95 > 0 && after.p95 <= pairedLimit(0.2),
      `${id} P95 outside the dev.3 movement budget`,
    )
  }
}

// Independent of move costs. Preserve the previous best release tails even
// when an unusually slow dev.3 comparison would make any gain look good.
export function checkRelease({ count, before, after }: PairedTiming) {
  const limit =
    count < 1000
      ? Math.min(1, pairedLimit(before.p95))
      : Math.min(count === 1000 ? 1 : 4.6, before.p95 * 0.75)
  assert.ok(
    before.p95 > 0 && after.p95 > 0 && within(after.p95, limit),
    `pan × ${count} release P95: ${before.p95} → ${after.p95} ms, expected (0, ${limit}]`,
  )
}

// Four runs per side. Use the midpoint of the two central values, as in
// the original dev.3 lifecycle analysis, not a percentile of the moves.
export function checkLifecycle({ kind, count, before, after }: ScalePair) {
  if (kind !== 'pan' || count < 1000) return
  const dev3 =
    count === 1000 ? { mountMs: 11.1, destroyMs: 12.35 } : { mountMs: 864.7, destroyMs: 1256.45 }
  for (const field of ['mountMs', 'destroyMs'] as const) {
    const median = ({ rounds }: ScaleResult) => {
      assert.equal(rounds.length, 4)
      const costs = rounds.map((round) => round[field]).sort((a, b) => a - b)
      assert.ok(
        costs.every((n) => Number.isFinite(n) && n > 0),
        `${field} invalid duration`,
      )
      const [, lower, upper] = costs
      assert.ok(lower !== undefined && upper !== undefined)
      return (lower + upper) / 2
    }
    const limit = Math.min(median(before), dev3[field]) * 0.75
    const candidate = median(after)
    assert.ok(candidate <= limit, `pan × ${count} median ${field}: ${candidate} ms > ${limit} ms`)
  }
}
