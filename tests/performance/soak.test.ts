import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { promisify } from 'node:util'
import { type SoakReport, verifySoak } from '../../tools/performance/soak-evidence.ts'

async function fullReport(): Promise<SoakReport> {
  return JSON.parse(await readFile('reports/soak.json', 'utf8'))
}

function sample(report: SoakReport, index: number) {
  const row = report.samples.at(index)
  assert.ok(row, `Missing sample ${index}`)
  return row
}

test('quick soak exercises real input, both adapters, forced GC and final disposal', async () => {
  const { stdout } = await promisify(execFile)(process.execPath, ['tools/soak.ts', '--quick'], {
    timeout: 45000,
  })
  const report: SoakReport = JSON.parse(stdout)
  await verifySoak(report, 'quick')
  await assert.rejects(
    () => verifySoak({ ...report, sourceDigest: '0'.repeat(64) }, 'quick'),
    /Workload changed/,
  )
  if (existsSync('reports/soak.json')) {
    const stored = await fullReport()
    const { sourceDigest } = stored
    if (sourceDigest !== report.sourceDigest) {
      await assert.rejects(verifySoak({ ...report, sourceDigest }, 'quick'), /Workload changed/)
      await assert.rejects(
        verifySoak({ ...stored, sourceDigest: report.sourceDigest }, 'archive'),
        /Workload changed/,
      )
    }
  }
})

if (existsSync('reports/soak.json') || process.env.CHECK_SOAK_REPORT === '1') {
  test('full evidence spans two hours on a single Chrome page', async () =>
    verifySoak(await fullReport(), 'full'))

  test('soak timing agrees with cycle deadlines, maximum start gap and both clocks', async () => {
    const report = await fullReport()
    const delayed = structuredClone(report)
    sample(delayed, 1).elapsedMs += 200
    await verifySoak(delayed, 'full')
    const changes: ((p: SoakReport) => void)[] = [
      (p) => (p.maxGapMs = 1),
      (p) => (sample(p, 1).elapsedMs = 599999),
      (p) => (sample(p, 1).elapsedMs = 299999),
      (p) => (p.baseline.cycles = 123),
      (p) => (p.disposed.cycles = 0),
      (p) => Object.assign(p.disposed.control, { documents: null }),
      (p) => Object.assign(p, { wallMs: String(p.wallMs) }),
      (p) => Object.assign(p, { elapsedMs: String(p.elapsedMs) }),
      (p) => {
        p.wallMs += 20000
        p.finishedAt = new Date(Date.parse(p.finishedAt) + 20000).toISOString()
      },
      (p) => {
        p.wallMs += 300000
        p.elapsedMs += 300000
        p.finishedAt = new Date(Date.parse(p.finishedAt) + 300000).toISOString()
      },
    ]
    for (const change of changes) {
      const copy = structuredClone(report)
      change(copy)
      await assert.rejects(verifySoak(copy, 'full'), change.toString())
    }
  })

  test('stored soak evidence rejects a stopped clock, a different bundle and self-reported heap failure', async () => {
    const report = await fullReport()
    await verifySoak(report, 'full')
    const changes: ((p: SoakReport) => void)[] = [
      (p) => (p.maxGapMs = 0),
      (p) => (p.sourceDigest = '0'.repeat(64)),
      (p) => (p.bundleDigest = '0'.repeat(64)),
      (p) => {
        const extra = 2 * 1024 * 1024
        sample(p, -1).library.heapBytes += extra
        p.summary.library.heapDeltaBytes += extra
        p.summary.library.peakHeapGrowthBytes = p.summary.library.heapDeltaBytes
        p.adjustedHeapDeltaBytes += extra
        p.budgets.heap = false
      },
    ]
    for (const change of changes) {
      const copy = structuredClone(report)
      change(copy)
      await assert.rejects(verifySoak(copy, 'full'))
    }
  })
}
