import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import type { BaselineReport } from '../../tools/performance/budgets.ts'

test('full performance evidence distinguishes simulated input from browser samples', async () => {
  const report: BaselineReport = JSON.parse(await readFile('reports/performance.json', 'utf8'))
  assert.equal(report.mode, 'full')
  assert.deepEqual(
    report.simulated.map((r) => r.hz),
    [60, 120],
  )
  for (const measurement of report.simulated) {
    assert.ok(measurement.maxErrorPx < 1e-6)
    assert.ok(measurement.samples >= 100000)
    assert.ok(measurement.movesPerSecond > 0)
  }
  const { memory, frames, mouse, react } = report.chrome
  assert.ok(memory.cycles >= 10000)
  assert.ok(memory.samples.length >= 5)
  assert.ok(memory.samples.every((entry) => entry.heapBytes > 0 && entry.listeners > 0))
  assert.deepEqual(
    mouse.map((r) => r.scenario),
    ['blank', 'native', 'drag', 'many'],
  )
  assert.ok(mouse.every((r) => r.trustedSamples > 0 && r.timeToBubbleMs.p95 >= 0))
  assert.ok(react.updates > 0)
  assert.equal(react.additionalRenders, 0)
  assert.equal(frames.length, 3)
  assert.ok(frames.every((frame) => frame.intervals >= 90 && frame.hz > 0))
  assert.ok(
    report.compatibility.some(
      (result) => result.engine === 'chromium' && result.status === 'passed',
    ),
  )
  assert.doesNotMatch(JSON.stringify(report), /file:\/\/|\/Users\/|[A-Za-z]:\\\\/)
})

test('the report and the runtime under test have the same source digest', async () => {
  const { matchesBenchmark } = await import('../../tools/measurement.ts')
  const data: BaselineReport = JSON.parse(await readFile('reports/performance.json', 'utf8'))
  assert.ok(
    await matchesBenchmark(data.sourceDigest),
    'Runtime or workload changed. Rerun node tools/benchmark.ts.',
  )
})
