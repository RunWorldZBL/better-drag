import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { promisify } from 'node:util'
import { verifySoak } from '../../tools/performance/soak-evidence.mjs'

test('quick soak exercises real input, both adapters, forced GC and final disposal', async () => {
  const { stdout } = await promisify(execFile)(process.execPath, ['tools/soak.mjs', '--quick'], {
    timeout: 45000,
  })
  const report = JSON.parse(stdout)
  await verifySoak(report, false)
  await assert.rejects(
    () => verifySoak({ ...report, sourceDigest: '0'.repeat(64) }, false),
    /Workload changed/,
  )
})

if (existsSync('reports/soak.json') || process.env.CHECK_SOAK_REPORT === '1') {
  test('full evidence spans two hours on a single Chrome page', async () =>
    verifySoak(JSON.parse(await readFile('reports/soak.json', 'utf8')), true))

  test('stored soak evidence rejects a stopped clock, a different bundle and self-reported heap failure', async () => {
    const report = JSON.parse(await readFile('reports/soak.json', 'utf8'))
    await verifySoak(report, true)
    for (const change of [
      (p) => (p.maxGapMs = 0),
      (p) => (p.bundleDigest = '0'.repeat(64)),
      (p) => {
        const extra = 2 * 1024 * 1024
        p.samples.at(-1).library.heapBytes += extra
        p.summary.library.heapDeltaBytes += extra
        p.summary.library.peakHeapGrowthBytes = p.summary.library.heapDeltaBytes
        p.adjustedHeapDeltaBytes += extra
        p.budgets.heap = false
      },
    ]) {
      const copy = structuredClone(report)
      change(copy)
      await assert.rejects(verifySoak(copy, true))
    }
  })
}
