import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { promisify } from 'node:util'

function verify(report, full) {
  assert.equal(report.mode, full ? 'full' : 'quick')
  assert.equal(report.completed, true)
  assert.equal(report.environment.headless, true)
  assert.match(report.environment.chrome, /^\d+\./)
  assert.doesNotMatch(JSON.stringify(report), /file:\/\/|\/Users\/|[A-Za-z]:\\\\/)
  assert.match(report.sourceDigest, /^[a-f0-9]{64}$/)
  assert.match(report.bundleDigest, /^[a-f0-9]{64}$/)
  assert.equal(report.sourcesStable, true)
  assert.equal(report.intervalMs, full ? 30000 : 500)
  assert.equal(report.targetMs, full ? 7200000 : 6000)
  assert.ok(report.elapsedMs >= report.targetMs)
  assert.ok(report.samples.length >= (full ? 25 : 4))
  assert.equal(report.cycles, full ? 240 : 12)
  assert.equal(report.interrupted, report.cycles / 2)
  assert.equal(report.web, report.cycles / 2)
  assert.equal(report.gestures, report.cycles / 2)
  assert.equal(report.errors, 0)
  for (const surface of ['control', 'library']) {
    for (const row of [report.baseline, ...report.samples, report.disposed]) {
      const sample = row[surface]
      assert.ok(
        sample.heapBytes > 0 &&
          sample.beforeGcBytes > 0 &&
          sample.listeners >= 0 &&
          sample.nodes > 0,
      )
    }
    assert.ok(report.samples.every((s, i) => !i || s.elapsedMs > report.samples[i - 1].elapsedMs))
    assert.ok(report.disposed[surface].listeners <= report.baseline[surface].listeners)
    assert.ok(report.disposed[surface].nodes <= report.baseline[surface].nodes)
    assert.equal(
      report.summary[surface].heapDeltaBytes,
      report.samples.at(-1)[surface].heapBytes - report.samples[0][surface].heapBytes,
    )
    assert.equal(report.trustedDrags[surface], report.cycles * 2)
  }
  assert.ok(report.samples[0].library.listeners > report.baseline.library.listeners)
  assert.ok(
    report.budgets.residentListeners && report.budgets.residentNodes && report.budgets.continuous,
  )
}

test('quick soak exercises real input, both adapters, forced GC and final disposal', async () => {
  const { stdout } = await promisify(execFile)(process.execPath, ['tools/soak.mjs', '--quick'], {
    timeout: 45000,
  })
  verify(JSON.parse(stdout), false)
})

if (process.env.CHECK_SOAK_REPORT === '1') {
  test('full evidence spans two hours on a single Chrome page', async () =>
    verify(JSON.parse(await readFile('reports/soak.json', 'utf8')), true))
}
