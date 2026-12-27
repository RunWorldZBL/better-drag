import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, globSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const here = import.meta.dirname
export const root = resolve(here, '../..')
export const viewport = { width: 900, height: 600 }
const json = (path) => JSON.parse(readFileSync(path, 'utf8'))
const lock = json(resolve(here, 'package-lock.json')).packages
const peers = ['interactjs', '@use-gesture/vanilla']

function digest(directory, paths) {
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
  const files = globSync('tests/comparisons/*.mjs', { cwd: root }).filter(
    (file) => !file.endsWith('.test.mjs'),
  )
  return digest(root, [...files, 'pnpm-lock.yaml', 'tests/comparisons/package-lock.json'])
}

function source(directory) {
  const files = globSync('packages/{core,web,gestures}/src/**/*.ts', { cwd: directory })
  const { version, license } = json(resolve(directory, 'publish.json'))
  return { version, license, sourceDigest: digest(directory, files) }
}

function subject(directory) {
  const revision = existsSync(resolve(directory, '.git'))
    ? execFileSync('git', ['rev-parse', 'HEAD'], { cwd: directory, encoding: 'utf8' }).trim()
    : null
  return { ...source(directory), revision }
}

export function verifyInstallation(directory = here) {
  for (const [path, expected] of Object.entries(lock)) {
    if (!path) continue
    const name = path.split('node_modules/').at(-1)
    const installed = json(resolve(directory, path, 'package.json'))
    assert.equal(installed.name, name, name)
    assert.equal(installed.version, expected.version, name)
    assert.equal(installed.license, expected.license, name)
  }
}

function dependencies() {
  return Object.fromEntries(
    peers.map((name) => {
      const { version, license } = lock[`node_modules/${name}`]
      return [name, { version, license }]
    }),
  )
}

export function metadata(baseline) {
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

export function maxError(run) {
  return Math.max(
    0,
    ...run.samples.map(({ input, output }) =>
      run.scenario === 'pinch'
        ? Math.abs((input[0] - 40) / 60 - output)
        : Math.hypot(input[0] - 40 - output[0], input[1] - 40 - output[1]),
    ),
  )
}

export function scenarios(quick) {
  const steps = quick ? 12 : 120
  const trace = Array.from({ length: steps }, (_, i) => [
    40 + ((i + 1) * 240) / steps,
    40 + ((i + 1) * 120) / steps,
  ])
  const reverse = trace.map(([x, y], i) => [i === steps - 1 ? x : i % 2 ? 60 : 250, y])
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

export function plan(quick, paired) {
  const slots = []
  for (const [scenario, workload] of Object.entries(scenarios(quick))) {
    const order = [...(paired ? ['baseline'] : []), 'candidate', ...(workload.touch ? [] : peers)]
    for (let round = 0; round < (quick ? 1 : order.length); round++) {
      for (const implementation of order) slots.push({ scenario, implementation, round })
      order.push(order.shift())
    }
  }
  return slots
}

export function summarize(runs) {
  const groups = Object.groupBy(runs, (r) => `${r.scenario}/${r.implementation}`)
  return Object.values(groups).map((group) => {
    const { scenario, implementation } = group[0]
    const times = group
      .flatMap((run) => run.samples.map((sample) => sample.ms))
      .sort((a, b) => a - b)
    const percentile = (p) => times[Math.ceil(times.length * p) - 1] ?? null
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

export function verify(report, baseline) {
  const { quick, workloads, runs, subjects, environment } = report
  assert.equal(report.status, 'passed')
  assert.equal(report.failure, undefined)
  assert.equal(report.schemaVersion, 1)
  assert.equal(typeof quick, 'boolean')
  assert.equal(report.methodDigest, methodDigest())
  assert.ok(Number.isFinite(Date.parse(report.recordedAt)))
  assert.deepEqual(environment.viewport, viewport)
  assert.equal(environment.headless, true)
  assert.equal(environment.crossOriginIsolated, true)
  assert.match(environment.chrome, /^\d+\./)
  const { baseline: base, candidate, ...others } = subjects
  assert.deepEqual(others, dependencies())
  for (const [item, directory] of [
    [candidate, root],
    ...(base || baseline ? [[base, baseline]] : []),
  ]) {
    const { revision, ...info } = item
    if (revision !== null) assert.match(revision, /^[0-9a-f]{40}$/)
    assert.match(info.sourceDigest, /^[0-9a-f]{64}$/)
    if (directory) assert.deepEqual(info, source(directory))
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

export function verifyRun(run, workloads) {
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
