import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { readdir, readFile } from 'node:fs/promises'
import test from 'node:test'
import { promisify } from 'node:util'

// Reconstruct the workload independently of the browser process that recorded it.
async function workloadDigest() {
  const files = ['tools/soak.mjs', 'tests/performance/soak.ts']
  for (const feature of ['core', 'web', 'gestures']) {
    const dir = `packages/${feature}/src`
    for (const file of await readdir(dir, { recursive: true }))
      if (file.endsWith('.ts')) files.push(`${dir}/${file.replaceAll('\\', '/')}`)
  }
  const digest = createHash('sha256')
  for (const file of files.sort()) digest.update(file).update(await readFile(file))
  return digest.digest('hex')
}

async function verify(report, full) {
  assert.equal(report.mode, full ? 'full' : 'quick')
  assert.equal(report.completed, true)
  assert.equal(report.environment.headless, true)
  assert.match(report.environment.chrome, /^\d+\./)
  assert.doesNotMatch(JSON.stringify(report), /file:\/\/|\/Users\/|[A-Za-z]:\\\\/)
  assert.match(report.sourceDigest, /^[a-f0-9]{64}$/)
  assert.match(report.bundleDigest, /^[a-f0-9]{64}$/)
  assert.equal(report.sourcesStable, true)
  assert.equal(
    report.sourceDigest,
    await workloadDigest(),
    'Workload changed. Re-run tools/soak.mjs.',
  )
  assert.equal(report.warmup, 8)
  assert.equal(report.sampleEvery, full ? 10 : 4)
  assert.ok(report.maxGapMs <= 2 * report.intervalMs)
  assert.ok(Math.abs(report.wallMs - report.elapsedMs) <= report.intervalMs)
  const wallTime = Date.parse(report.finishedAt) - Date.parse(report.startedAt)
  assert.ok(Math.abs(wallTime - report.wallMs) < 1000)
  assert.equal(report.intervalMs, full ? 30000 : 500)
  assert.equal(report.targetMs, full ? 7200000 : 6000)
  assert.ok(report.elapsedMs >= report.targetMs)
  assert.equal(report.samples.length, full ? 25 : 4)
  for (const [i, row] of report.samples.entries()) {
    assert.equal(row.cycles, i * report.sampleEvery)
    assert.ok(row.elapsedMs >= row.cycles * report.intervalMs)
    assert.ok(row.elapsedMs <= report.elapsedMs)
  }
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
    const first = report.samples[0][surface]
    const last = report.samples.at(-1)[surface]
    for (const [field, delta, peak, after] of [
      ['heapBytes', 'heapDeltaBytes', 'peakHeapGrowthBytes', 'disposedHeapDeltaBytes'],
      ['listeners', 'listenerDelta', 'peakListenerGrowth', 'disposedListenerDelta'],
      ['nodes', 'nodeDelta', 'peakNodeGrowth', 'disposedNodeDelta'],
    ]) {
      const maximum = Math.max(...report.samples.map((row) => row[surface][field]))
      assert.equal(report.summary[surface][peak], maximum - first[field])
      assert.equal(report.summary[surface][delta], last[field] - first[field])
      assert.equal(
        report.summary[surface][after],
        report.disposed[surface][field] - report.baseline[surface][field],
      )
    }
    assert.equal(report.trustedDrags[surface], report.cycles * 2)
  }
  assert.equal(
    report.adjustedHeapDeltaBytes,
    report.summary.library.heapDeltaBytes - report.summary.control.heapDeltaBytes,
  )
  assert.equal(report.budgets.heap, report.summary.library.heapDeltaBytes <= 1024 * 1024)
  for (const name of ['clean', 'reproducible', 'released'])
    assert.equal(report.budgets[name], true, name)
  assert.ok(report.summary.library.peakListenerGrowth <= 0)
  assert.ok(report.summary.library.peakNodeGrowth <= 0)
  assert.ok(report.samples[0].library.listeners > report.baseline.library.listeners)
  assert.ok(
    report.budgets.residentListeners && report.budgets.residentNodes && report.budgets.continuous,
  )
}

test('quick soak exercises real input, both adapters, forced GC and final disposal', async () => {
  const { stdout } = await promisify(execFile)(process.execPath, ['tools/soak.mjs', '--quick'], {
    timeout: 45000,
  })
  const report = JSON.parse(stdout)
  await verify(report, false)
  await assert.rejects(
    () => verify({ ...report, sourceDigest: '0'.repeat(64) }, false),
    /Workload changed/,
  )
})

if (existsSync('reports/soak.json') || process.env.CHECK_SOAK_REPORT === '1') {
  test('full evidence spans two hours on a single Chrome page', async () =>
    verify(JSON.parse(await readFile('reports/soak.json', 'utf8')), true))
}
