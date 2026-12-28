import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, globSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

import type { Point, Sample, Snapshot } from './page.ts'

const peers = ['interactjs', '@use-gesture/vanilla'] as const
type Peer = (typeof peers)[number]
type Implementation = 'baseline' | 'candidate' | Peer
const scenarioNames = ['pinch', 'continuous', 'reverse', 'grid', 'throttled'] as const
type Scenario = (typeof scenarioNames)[number]

export interface Workload {
  trace: Point[]
  cpuRate: number
  cells: number
  touch?: boolean
}
type Workloads = Record<Scenario, Workload>
export interface Slot {
  scenario: Scenario
  implementation: Implementation
  round: number
}
export interface Failure extends Partial<Slot> {
  stage: string
  name: string
}

// A page failure can leave only the inputs collected before the failure.
export interface Run extends Slot, Partial<Snapshot> {
  samples: Sample[]
  cpuRate: number
  errors: Failure[]
  maxError: number
}
export interface ComparisonEnvironment {
  os: string
  arch: string
  node: string
  chrome: string
  headless: boolean
  viewport: typeof viewport
  crossOriginIsolated: boolean
}
interface PackageInfo {
  version: string
  license: string
}
type Metadata = ReturnType<typeof metadata>
export interface ComparisonAttempt extends Partial<Metadata> {
  quick: boolean
  workloads: Workloads
  runs: Run[]
  status: 'passed' | 'failed'
  failure?: Failure
  environment?: ComparisonEnvironment
  summary?: ReturnType<typeof summarize>
}

export type ComparisonReport = ComparisonAttempt &
  Metadata & {
    environment: ComparisonEnvironment
    summary: ReturnType<typeof summarize>
  }
export type PairedComparisonReport = ComparisonReport & {
  subjects: { baseline: ReturnType<typeof subject> }
}

const here = import.meta.dirname
export const root = resolve(here, '../..')
export const viewport = { width: 900, height: 600 }
const json = <T>(path: string): T => JSON.parse(readFileSync(path, 'utf8'))
const { packages: lock } = json<{ packages: Record<string, PackageInfo> }>(
  resolve(here, 'package-lock.json'),
)

function digest(directory: string, paths: string[]) {
  const hash = createHash('sha256')
  for (const path of paths.sort())
    hash
      .update(path)
      .update('\0')
      .update(readFileSync(resolve(directory, path)))
      .update('\0')
  return hash.digest('hex')
}
function methodDigest() {
  const files = globSync('tests/comparisons/*.ts', { cwd: root }).filter(
    (file) => !file.endsWith('.test.ts'),
  )
  return digest(root, [...files, 'pnpm-lock.yaml', 'tests/comparisons/package-lock.json'])
}

function source(directory: string) {
  const files = globSync('packages/{core,web,gestures}/src/**/*.ts', { cwd: directory })
  const { version, license } = json<PackageInfo>(resolve(directory, 'publish.json'))
  return { version, license, sourceDigest: digest(directory, files) }
}

function subject(directory: string) {
  const revision = existsSync(resolve(directory, '.git'))
    ? execFileSync('git', ['rev-parse', 'HEAD'], { cwd: directory, encoding: 'utf8' }).trim()
    : null
  return { ...source(directory), revision }
}

export function verifyInstallation(directory = here) {
  for (const [path, expected] of Object.entries(lock)) {
    if (!path) continue
    const name = path.split('node_modules/').at(-1)
    const installed = json<PackageInfo & { name: string }>(resolve(directory, path, 'package.json'))
    assert.equal(installed.name, name, name)
    assert.equal(installed.version, expected.version, name)
    assert.equal(installed.license, expected.license, name)
  }
}

function dependencies() {
  function info(name: Peer) {
    const entry = lock[`node_modules/${name}`]
    assert.ok(entry, name)
    const { version, license } = entry
    return { version, license }
  }
  return { interactjs: info('interactjs'), '@use-gesture/vanilla': info('@use-gesture/vanilla') }
}

export function metadata(baseline?: string) {
  verifyInstallation()
  return {
    schemaVersion: 1,
    recordedAt: new Date().toISOString(),
    methodDigest: methodDigest(),
    subjects: {
      ...(baseline ? { baseline: subject(baseline) } : {}),
      candidate: subject(root),
      ...dependencies(),
    },
  }
}

export function maxError(run: Pick<Run, 'scenario' | 'samples'>) {
  return Math.max(
    0,
    ...run.samples.map(({ input, output }) => {
      if (run.scenario === 'pinch') {
        assert.ok(typeof output === 'number')
        return Math.abs((input[0] - 40) / 60 - output)
      }
      assert.ok(Array.isArray(output))
      return Math.hypot(input[0] - 40 - output[0], input[1] - 40 - output[1])
    }),
  )
}

export function scenarios(quick: boolean): Workloads {
  const steps = quick ? 12 : 120
  const trace: Point[] = Array.from({ length: steps }, (_, i) => [
    40 + ((i + 1) * 240) / steps,
    40 + ((i + 1) * 120) / steps,
  ])
  const reverse: Point[] = trace.map(([x, y], i) => [i === steps - 1 ? x : i % 2 ? 60 : 250, y])
  return {
    pinch: {
      touch: true,
      cpuRate: 1,
      cells: 0,
      trace: Array.from({ length: quick ? 12 : 60 }, (_, i) => [
        100 + (i + 1) * (quick ? 5 : 1),
        40,
      ]),
    },
    continuous: { trace, cpuRate: 1, cells: 0 },
    reverse: { trace: reverse, cpuRate: 1, cells: 0 },
    grid: { trace, cpuRate: 1, cells: 1200 },
    throttled: { trace, cpuRate: 4, cells: 1200 },
  }
}

export function plan(quick: boolean, paired: boolean) {
  const slots: Slot[] = []
  const workloads = scenarios(quick)
  for (const scenario of scenarioNames) {
    const order: Implementation[] = paired ? ['baseline', 'candidate'] : ['candidate']
    if (!workloads[scenario].touch) order.push(...peers)
    for (let round = 0; round < (quick ? 1 : order.length); round++) {
      for (const implementation of order) slots.push({ scenario, implementation, round })
      order.push(...order.splice(0, 1))
    }
  }
  return slots
}

export function summarize(runs: Run[]) {
  const groups = new Map<string, Run[]>()
  for (const run of runs) {
    const key = `${run.scenario}/${run.implementation}`
    const group = groups.get(key)
    if (group) group.push(run)
    else groups.set(key, [run])
  }
  return Array.from(groups.values(), (group) => {
    assert.ok(group[0])
    const { scenario, implementation } = group[0]
    const times = group
      .flatMap((run) => run.samples.map((sample) => sample.ms))
      .sort((a, b) => a - b)
    const percentile = (p: number) => times[Math.ceil(times.length * p) - 1] ?? null
    return {
      scenario,
      implementation,
      samples: times.length,
      p50: percentile(0.5),
      p95: percentile(0.95),
      p99: percentile(0.99),
      maxError: Math.max(...group.map((run) => run.maxError)),
    }
  })
}

export function verify(
  report: ComparisonAttempt,
  baseline?: string,
  expectedMethodDigest = methodDigest(),
): asserts report is ComparisonReport {
  const { quick, workloads, runs, subjects, environment } = report
  assert.equal(report.status, 'passed')
  assert.equal(report.failure, undefined)
  assert.equal(report.schemaVersion, 1)
  assert.equal(typeof quick, 'boolean')
  assert.equal(report.methodDigest, expectedMethodDigest)
  assert.ok(environment && subjects && report.recordedAt)
  assert.ok(Number.isFinite(Date.parse(report.recordedAt)))
  assert.deepEqual(environment.viewport, viewport)
  assert.equal(environment.headless, true)
  assert.equal(environment.crossOriginIsolated, true)
  assert.match(environment.chrome, /^\d+\./)
  const { baseline: base, candidate, ...others } = subjects
  assert.deepEqual(others, dependencies())
  function verifySubject(item: ReturnType<typeof subject>, directory?: string) {
    const { revision, ...info } = item
    if (revision !== null) assert.match(revision, /^[0-9a-f]{40}$/)
    assert.match(info.sourceDigest, /^[0-9a-f]{64}$/)
    if (directory) assert.deepEqual(info, source(directory))
  }
  verifySubject(candidate, root)
  if (base || baseline) {
    assert.ok(base)
    verifySubject(base, baseline)
  }
  assert.deepEqual(workloads, scenarios(quick))
  const actual = runs.map(({ scenario, implementation, round }) => ({
    scenario,
    implementation,
    round,
  }))
  assert.deepEqual(actual, plan(quick, Boolean(base)))
  for (const run of runs) verifyRun(run, workloads)
  assert.deepEqual(report.summary, summarize(runs))
}

export function verifyRun(run: Run, workloads: Workloads) {
  const { trace, cpuRate, cells, touch } = workloads[run.scenario]
  assert.deepEqual(run.errors, [])
  assert.equal(run.cpuRate, cpuRate)
  assert.equal(run.cells, cells)
  assert.deepEqual(
    run.samples.map((s) => s.input),
    trace,
    run.implementation,
  )
  let prior = 0
  for (const { trusted, ms, atMs, output } of run.samples) {
    assert.equal(trusted, true)
    assert.ok(Number.isFinite(ms) && ms >= 0)
    assert.ok(Number.isFinite(atMs) && atMs >= prior)
    prior = atMs
    assert.ok(
      touch
        ? Number.isFinite(output)
        : Array.isArray(output) && output.length === 2 && output.every(Number.isFinite),
    )
  }
  assert.equal(run.writes, trace.length, run.implementation)
  assert.equal(run.releases, 1)
  assert.deepEqual(run.releaseEvents, [
    {
      type: 'pointerup',
      pointerType: touch ? 'touch' : 'mouse',
      trusted: true,
      moves: trace.length,
      writes: trace.length,
    },
  ])
  assert.equal(run.maxError, maxError(run))
  assert.ok(run.maxError < 1e-6)
  if (touch) assert.equal(run.contacts, 2)
  assert.deepEqual(run.endpoint, touch ? 2 : [240, 120])
}
