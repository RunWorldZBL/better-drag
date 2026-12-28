import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { build } from 'vite'
import { archivedInput } from './archive.ts'
import { timestamp } from './budgets.ts'
import type { Environment } from './runtime.ts'

export type Surface = 'control' | 'library'
export type Counters = {
  beforeGcBytes: number
  heapBytes: number
  listeners: number
  nodes: number
  documents: number
}
export type Snapshot = { cycles: number } & Record<Surface, Counters>
type Summary = {
  heapDeltaBytes: number
  peakHeapGrowthBytes: number
  listenerDelta: number
  peakListenerGrowth: number
  nodeDelta: number
  peakNodeGrowth: number
  disposedListenerDelta: number
  disposedNodeDelta: number
  disposedHeapDeltaBytes: number
}
export type SoakProgress = {
  mode: 'quick' | 'full'
  environment: Environment & { viewport: { width: number; height: number } }
  sourceDigest: string
  bundleDigest: string
  targetMs: number
  intervalMs: number
  sampleEvery: number
  warmup: number
  completed: boolean
  errors: number
  cycles: number
  web: number
  gestures: number
  interrupted: number
  maxGapMs: number
  trustedDrags: Record<Surface, number>
  samples: (Snapshot & { elapsedMs: number })[]
}

const budgetNames = [
  'clean',
  'reproducible',
  'released',
  'heap',
  'residentListeners',
  'residentNodes',
  'continuous',
] as const
export type SoakReport = SoakProgress & {
  baseline: Snapshot
  startedAt: string
  elapsedMs: number
  wallMs: number
  finishedAt: string
  disposed: Snapshot
  sourcesStable: boolean
  summary: Record<Surface, Summary>
  adjustedHeapDeltaBytes: number
  budgets: Record<(typeof budgetNames)[number], boolean>
}

// Reconstruct the workload independently of the browser process that recorded it.
async function workloadDigest(runner: 'tools/soak.ts' | 'tools/soak.mjs') {
  const files = [runner, 'tests/performance/soak.ts']
  for (const feature of ['core', 'web', 'gestures']) {
    const dir = `packages/${feature}/src`
    for (const file of await readdir(dir, { recursive: true }))
      if (file.endsWith('.ts')) files.push(`${dir}/${file.replaceAll('\\', '/')}`)
  }
  const digest = createHash('sha256')
  for (const file of files.sort()) {
    // Only the old runner comes from Git. SDK and fixture bytes must still match on disk.
    const bytes = file === 'tools/soak.mjs' ? archivedInput(file) : await readFile(file)
    digest.update(file).update(bytes)
  }
  return digest.digest('hex')
}

async function bundleDigest() {
  const built = await build({
    configFile: false,
    logLevel: 'error',
    build: {
      write: false,
      lib: { entry: 'tests/performance/soak.ts', name: 'Soak', formats: ['iife'] },
    },
  })
  const bundle = Array.isArray(built) ? built[0] : built
  assert.ok(bundle && 'output' in bundle, 'Expected a Vite build output')
  const chunk = bundle.output.find((o) => o.type === 'chunk')
  assert.ok(chunk, 'Expected a soak fixture script')
  return createHash('sha256').update(chunk.code).digest('hex')
}

function verifySchedule(report: SoakReport, full: boolean) {
  const { intervalMs, targetMs, cycles, elapsedMs, wallMs, maxGapMs, samples } = report
  assert.equal(report.warmup, 8)
  assert.equal(report.sampleEvery, full ? 10 : 4)
  assert.equal(intervalMs, full ? 30000 : 500)
  assert.equal(targetMs, full ? 7200000 : 6000)
  assert.equal(cycles, targetMs / intervalMs)
  assert.equal(report.baseline.cycles, 0)
  assert.equal(report.disposed.cycles, cycles)
  assert.ok([elapsedMs, wallMs, maxGapMs].every(Number.isSafeInteger))
  assert.ok(elapsedMs >= targetMs)

  // Date.now() brackets the same window as performance.now(). Allow clock
  // adjustment over two hours, but not a large part of a 30-second period.
  const skew = Math.abs(wallMs - elapsedMs)
  assert.ok(skew <= Math.min(intervalMs, 5000), 'Soak clocks disagree')
  const wallTime = timestamp(report.finishedAt) - timestamp(report.startedAt)
  assert.ok(Math.abs(wallTime - wallMs) < 1000)
  // The last start occurs at or after the target. Its wall time is the sum
  // of all start gaps. Allow one millisecond for integer clock resolution.
  assert.ok(maxGapMs * cycles + skew + 1 >= targetMs, 'Impossible maximum start gap')
  assert.ok(maxGapMs <= 2 * intervalMs)

  // A sample includes the cycle and GC. Allow a full observed gap for this
  // work after its absolute deadline, and a final save before stopping.
  assert.equal(samples.length, cycles / report.sampleEvery + 1)
  const first = samples[0]
  const last = samples.at(-1)
  assert.ok(first && last)
  assert.equal(first.elapsedMs, 0)
  let previous = -1
  for (const [i, row] of samples.entries()) {
    assert.equal(row.cycles, i * report.sampleEvery)
    assert.ok(Number.isSafeInteger(row.elapsedMs))
    const delay = row.elapsedMs - row.cycles * intervalMs
    assert.ok(delay >= 0 && delay <= maxGapMs + skew + 1, `Off-schedule sample ${i}`)
    assert.ok(row.elapsedMs > previous)
    previous = row.elapsedMs
  }
  const finalSaveMs = elapsedMs - last.elapsedMs
  assert.ok(finalSaveMs >= 0 && finalSaveMs <= intervalMs)
  return { first, last }
}

export async function verifySoak(report: SoakReport, mode: 'quick' | 'full' | 'archive') {
  const full = mode !== 'quick'
  assert.equal(report.mode, full ? 'full' : 'quick')
  assert.equal(report.completed, true)
  assert.equal(report.environment.headless, true)
  assert.deepEqual(report.environment.viewport, { width: 600, height: 400 })
  assert.match(report.environment.chrome, /^\d+\./)
  assert.doesNotMatch(JSON.stringify(report), /file:\/\/|\/Users\/|[A-Za-z]:\\\\/)
  assert.match(report.sourceDigest, /^[a-f0-9]{64}$/)
  assert.equal(report.sourcesStable, true)
  // The standalone full check can inspect either a new local run or the stored two-hour
  // report. Release validation always requests the original workload explicitly.
  let expected = await workloadDigest(mode === 'archive' ? 'tools/soak.mjs' : 'tools/soak.ts')
  if (mode === 'full' && report.sourceDigest !== expected)
    expected = await workloadDigest('tools/soak.mjs')
  assert.equal(report.sourceDigest, expected, 'Workload changed. Re-run tools/soak.ts.')
  const { first: initial, last: final } = verifySchedule(report, full)
  assert.equal(report.interrupted, report.cycles / 2)
  assert.equal(report.web, report.cycles / 2)
  assert.equal(report.gestures, report.cycles / 2)
  assert.equal(report.errors, 0)
  for (const surface of ['control', 'library'] as const) {
    for (const row of [report.baseline, ...report.samples, report.disposed]) {
      const sample = row[surface]
      assert.ok(Number.isSafeInteger(sample.documents) && sample.documents > 0)
      assert.ok(
        [sample.heapBytes, sample.beforeGcBytes, sample.listeners, sample.nodes].every(
          Number.isSafeInteger,
        ),
      )
      assert.ok(
        sample.heapBytes > 0 &&
          sample.beforeGcBytes > 0 &&
          sample.listeners >= 0 &&
          sample.nodes > 0,
      )
    }
    assert.ok(report.disposed[surface].listeners <= report.baseline[surface].listeners)
    assert.ok(report.disposed[surface].nodes <= report.baseline[surface].nodes)
    const first = initial[surface]
    const last = final[surface]
    for (const [field, delta, peak, after] of [
      ['heapBytes', 'heapDeltaBytes', 'peakHeapGrowthBytes', 'disposedHeapDeltaBytes'],
      ['listeners', 'listenerDelta', 'peakListenerGrowth', 'disposedListenerDelta'],
      ['nodes', 'nodeDelta', 'peakNodeGrowth', 'disposedNodeDelta'],
    ] as const) {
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
  assert.ok(report.summary.library.heapDeltaBytes <= 1024 * 1024)
  for (const name of budgetNames) assert.equal(report.budgets[name], true, name)
  assert.ok(report.summary.library.peakListenerGrowth <= 0)
  assert.ok(report.summary.library.peakNodeGrowth <= 0)
  assert.ok(initial.library.listeners > report.baseline.library.listeners)
  assert.equal(report.bundleDigest, await bundleDigest(), 'Soak bundle changed')
}
