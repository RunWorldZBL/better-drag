import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { type PairedComparisonReport, verify } from '../../tests/comparisons/report.ts'
import { sourceDigest } from '../measurement.ts'
import {
  archivedComparisonDigest,
  measuredRevision,
  verifyArchivedAncestor,
  verifyArchivedWorkload,
} from './archive.ts'
import {
  type BaselineReport,
  checkBaseline,
  checkLifecycle,
  checkPair,
  timestamp,
} from './budgets.ts'
import { analyzePanel, validateScreen } from './display.ts'
import { type PanelReport, panelFiles, tasks } from './panel-run.ts'
import { type ReleaseReport, verifyReleases } from './release-run.ts'
import { type Environment, type RuntimeInfo, runtimeInfo, type Sources } from './runtime.ts'
import { cases, type ScalePair, summarize, validateTrial } from './scale.ts'
import { type ScaleReport, scaleFiles } from './scale-run.ts'
import { type SoakReport, verifySoak } from './soak-evidence.ts'

export function verifyPair(row: ScalePair, rounds: number, steps: number) {
  for (const results of [row.before, row.after]) {
    assert.equal(results.rounds.length, rounds)
    for (const trial of results.rounds) validateTrial(row, steps, trial)
    const { rounds: samples, ...summary } = results
    assert.deepEqual(summary, summarize(samples))
  }
  checkPair(row)
  checkLifecycle(row)
}

export async function verifyPanels(panels: PanelReport[], sources: Sources) {
  assert.deepEqual(
    panels.map((r) => r.hz),
    [60, 120, 144],
  )
  const first = panels[0]
  assert.ok(first)
  const primary = first.screen.before
  verifyArchivedWorkload(first.workloadSha256, panelFiles)
  const order = tasks.flatMap((task) =>
    (task === 'blank' || task === 'native' ? ['control'] : ['before', 'after']).map((version) => ({
      task,
      version,
    })),
  )
  for (const report of panels) {
    const { hz, screen, environment, scenarios } = report
    assert.equal(report.workloadSha256, first.workloadSha256)
    timestamp(report.recordedAt)
    assert.deepEqual(report.sources, sources)
    assert.equal(environment.headless, false)
    assert.equal(environment.os, 'darwin')
    assert.deepEqual(environment, first.environment)
    for (const sample of [screen.before, screen.after]) {
      validateScreen(hz, sample, screen.window)
      for (const key of ['width', 'height', 'pixelsWide', 'pixelsHigh'] as const)
        assert.equal(sample[key], primary[key])
    }
    assert.deepEqual(
      scenarios.map(({ task, version }) => ({ task, version })),
      order,
    )
    for (const { task, version, runs, ...stats } of scenarios) {
      assert.deepEqual(stats, analyzePanel(task, hz, runs))
      if (version === 'control' || (version === 'after' && task === 'drag')) {
        assert.ok(stats.frames.matched, `${hz}Hz ${task}: browser cadence out of range`)
      }
      if (version === 'after' && task === 'drag') {
        assert.ok(
          stats.frames.late / stats.frames.samples <= 0.02,
          `${hz}Hz drag: too many long intervals`,
        )
        assert.ok(
          stats.processing.p95 <= (hz === 60 ? 1 : 0.5),
          `${hz}Hz drag: input processing P95 over budget`,
        )
      }
    }
  }
}

const baseline = {
  version: '1.0.0-dev.3',
  revision: 'd137f3b7ad88811d8c305665723cc8940c6c00f7',
  clean: true,
  runtimeSha256: '4b3fe118625f9462cf0bf7fb4f833412aa76b1c659fda1716805751f86338b98',
}

// The first stable SDK promotes exactly the measured dev.4 runtime. Preserve
// the original labels in every sample, including comparisons shown by the site.
const measured = {
  revision: measuredRevision,
  version: '1.0.0-dev.4',
}

type Manifest = { name: string; version: string } & Record<string, unknown>
export function verifyPromotion(subject: RuntimeInfo, original: Manifest, current: Manifest) {
  assert.equal(subject.revision, measured.revision)
  assert.equal(subject.version, measured.version)
  assert.equal(original.version, measured.version)
  assert.equal(original.name, 'better-drag')
  // Browser bundles now live outside npm. Only their two CDN defaults are retired.
  const { unpkg: _unpkg, jsdelivr: _jsdelivr, ...runtime } = original
  assert.deepEqual(current, {
    ...runtime,
    // Vue is a separate entry. The measured runtime and its lockfile are
    // still checked below against the dev.4 inputs, byte for byte.
    version: '1.1.0-dev.1',
    peerDependencies: { ...(original.peerDependencies as object), vue: '*' },
    peerDependenciesMeta: { ...(original.peerDependenciesMeta as object), vue: { optional: true } },
    homepage: 'https://runworldzbl.github.io/better-drag-site/',
    // Pin the new discovery metadata just as strictly as the measured runtime fields.
    description:
      'Framework-agnostic drag, drop, gestures and motion for the web. Optional React, React Native and Vue bindings.',
    keywords: [
      'drag',
      'drop',
      'gesture',
      'sortable',
      'touch',
      'pointer',
      'react',
      'react-native',
      'javascript',
      'typescript',
      'vue',
      'angular',
      'svelte',
      'solid-js',
    ],
  })
}

function publishedVersion(subject: RuntimeInfo) {
  const original: Manifest = JSON.parse(
    execFileSync('git', ['show', `${measured.revision}:publish.json`], { encoding: 'utf8' }),
  )
  const current: Manifest = JSON.parse(readFileSync('publish.json', 'utf8'))
  verifyPromotion(subject, original, current)
  return current.version
}

export async function verifyScale(report: ScaleReport) {
  assert.equal(report.mode, 'full')
  timestamp(report.recordedAt)
  assert.equal(report.environment.headless, true)
  assert.deepEqual(report.environment.viewport, { width: 800, height: 840 })
  assert.equal(report.rounds, 4)
  assert.equal(report.steps, 96)
  verifyArchivedWorkload(report.workloadSha256, scaleFiles)
  const { before, after } = report.sources
  assert.deepEqual(before, baseline, 'Expected the released dev.3 baseline')
  const { version, runtimeSha256, clean } = await runtimeInfo()
  assert.equal(clean, true, 'Commit runtime changes before verifying evidence')
  assert.equal(version, publishedVersion(after))
  assert.equal(after.runtimeSha256, runtimeSha256, 'Measurements do not match current code')
  assert.notEqual(after.runtimeSha256, baseline.runtimeSha256)
  assert.equal(after.clean, true)
  assert.match(after.revision, /^[a-f0-9]{40}$/)
  assert.notEqual(after.revision, baseline.revision)
  // In CI we fetch history. A duplicated label across every report still
  // has to identify an ancestor with the measured runtime and lockfile.
  execFileSync('git', ['merge-base', '--is-ancestor', baseline.revision, after.revision])
  // #81 changed commit subjects. Reports and archived workloads retain their original IDs.
  const prefixedMeasurement = 'a9aec234ed813b552c546dd2829104fdd012ad6f'
  verifyArchivedAncestor(measuredRevision, prefixedMeasurement, 'HEAD')
  const inputs = ['packages', 'pnpm-lock.yaml', 'tsconfig.build.json', 'tsconfig.json']
  execFileSync('git', ['diff', '--quiet', 'HEAD', '--', ...inputs, 'publish.json'])
  execFileSync('git', ['diff', '--quiet', after.revision, 'HEAD', '--', ...inputs])
  assert.deepEqual(
    report.scenarios.map(({ kind, count }) => ({ kind, count })),
    cases,
  )
  for (const row of report.scenarios) verifyPair(row, report.rounds, report.steps)
}

export function verifyPeers(
  report: PairedComparisonReport,
  sources: Sources,
  baselineDirectory?: string,
) {
  assert.equal(report.quick, false)
  timestamp(report.recordedAt)
  assert.deepEqual(sources.before, baseline, 'Expected the released dev.3 baseline')
  for (const [name, ref] of [
    ['baseline', 'before'],
    ['candidate', 'after'],
  ] as const) {
    const subject = report.subjects[name]
    assert.equal(subject.revision, sources[ref].revision)
    assert.equal(subject.version, sources[ref].version)
    assert.equal(subject.license, 'MIT')
  }
  // The unchanged comparison runner compares the candidate to the local
  // manifest. Validate the archived identity above, then give that runner a
  // transient view of the current version. Digests and samples stay untouched.
  const version = publishedVersion(sources.after)
  const candidate = { ...report.subjects.candidate, version }
  verify(
    { ...report, subjects: { ...report.subjects, candidate } },
    baselineDirectory,
    archivedComparisonDigest(),
  )
  assert.equal(
    report.subjects.baseline.sourceDigest,
    'f6b134bb319509fd0b5046d8b681a2be099b7f30144ea47cebdecf8038dfa048',
  )
}

export type Reports = {
  scale: ScaleReport
  display: PanelReport[]
  'release-cost': ReleaseReport
  comparison: PairedComparisonReport
  performance: BaselineReport
  soak: SoakReport
}

const load = <K extends keyof Reports>(name: K): Reports[K] =>
  JSON.parse(readFileSync(`reports/${name}.json`, 'utf8'))

function verifyEnvironment(
  report: { environment: Omit<Environment, 'chrome'> & { chrome?: string } },
  expected: Environment,
  chrome = report.environment.chrome,
) {
  assert.equal(chrome, expected.chrome)
  for (const key of ['os', 'arch', 'node'] as const) {
    assert.match(expected[key], /\S/)
    assert.equal(report.environment[key], expected[key])
  }
  assert.doesNotMatch(
    JSON.stringify(report),
    /file:\/\/|\/Users\/|\/home\/|[A-Za-z]:\\\\|127\.0\.0\.1|192\.168\./,
  )
}

async function verifyComparisons(baselineDirectory?: string) {
  const scale = load('scale')
  const panels = load('display')
  const peers = load('comparison')
  const releases = load('release-cost')
  await verifyScale(scale)
  if (baselineDirectory) assert.deepEqual(await runtimeInfo(baselineDirectory), baseline)
  await verifyPanels(panels, scale.sources)
  verifyPeers(peers, scale.sources, baselineDirectory)
  timestamp(releases.recordedAt)
  await verifyReleases(releases, scale.sources)
  for (const report of [scale, peers, releases, ...panels])
    verifyEnvironment(report, scale.environment)
  return scale
}

export async function verifyStandalone(
  performance: BaselineReport,
  soak: SoakReport,
  environment: Environment,
) {
  checkBaseline(performance)
  assert.equal(performance.sourceDigest, await sourceDigest('archive'), 'Benchmark sources changed')
  verifyEnvironment(performance, environment, performance.chrome.version)
  verifyEnvironment(soak, environment)
  await verifySoak(soak, 'archive')
}

// #68 recorded the choice of a complete run, not independent percentiles.
// Hash each four-file sequence in sampling order. The physical display and
// the continuous soak are separate experiments, checked by verifyReports.
const runs = {
  c: '39f227ec96dd48fcfd983329a7249874b5a9d2498564d9e70196aab156cdfff1',
  d: '84fcfd0a29298a2240b96d94ee352ae1bc3fb05b5721f82cc012934e321a254e',
  e: 'd83c27197f382cb8a83abf9e1cb1b6c0243bc5acdabb3de0cfcd506dfb592096',
}

export async function verifyReplications(read: (name: string) => Buffer = readFileSync) {
  let last = 0
  const medians = []
  const source = await sourceDigest('archive')
  let reference: { environments: unknown[]; sources: Sources } | undefined
  for (const [id, expected] of Object.entries(runs)) {
    const prefix = id === 'e' ? 'reports/' : `docs/performance-evidence/26f545c-${id}-`
    const digest = createHash('sha256')
    function readReport<K extends 'performance' | 'scale' | 'release-cost' | 'comparison'>(
      name: K,
    ): Reports[K] {
      const bytes = read(`${prefix}${name}.json`)
      digest.update(bytes)
      const report: Reports[K] = JSON.parse(bytes.toString('utf8'))
      const date = timestamp(report.recordedAt)
      assert.ok(date > last, `A complete run must be chronological: ${id} ${name}`)
      last = date
      return report
    }
    const basic = readReport('performance')
    const scale = readReport('scale')
    const releases = readReport('release-cost')
    const peers = readReport('comparison')
    assert.equal(digest.digest('hex'), expected, `Run ${id} digest mismatch`)
    const environments = [basic, scale, releases, peers].map((report) => report.environment)
    reference ??= { environments, sources: scale.sources }
    assert.deepEqual(environments, reference.environments)
    assert.deepEqual(scale.sources, reference.sources)
    checkBaseline(basic)
    assert.equal(basic.sourceDigest, source)
    verifyEnvironment(basic, scale.environment, basic.chrome.version)
    await verifyReleases(releases, scale.sources)
    verifyPeers(peers, scale.sources)
    const pan = scale.scenarios.find((row) => row.kind === 'pan' && row.count === 1000)
    assert.ok(pan)
    if (id === 'c') {
      // C must still expose precisely the original overrun, with every
      // other row and all stroke-level measurements independently checked.
      await assert.rejects(verifyScale(scale), /pan × 1000 median destroyMs:/)
      for (const row of scale.scenarios) if (row !== pan) verifyPair(row, scale.rounds, scale.steps)
    } else await verifyScale(scale)
    const values = pan.after.rounds.map((r) => r.destroyMs).sort((a, b) => a - b)
    assert.ok(values[1] !== undefined && values[2] !== undefined)
    medians.push({ id, value: (values[1] + values[2]) / 2 })
  }
  const middle = medians.sort((a, b) => a.value - b.value)[1]?.id
  assert.equal(middle, 'e', 'Expected the complete middle run in reports/')
  return middle
}

export async function verifyReports(baselineDirectory?: string) {
  await verifyReplications()
  const scale = await verifyComparisons(baselineDirectory)
  await verifyStandalone(load('performance'), load('soak'), scale.environment)
  return scale.sources
}

if (import.meta.main) {
  const { values, positionals } = parseArgs({
    options: { 'comparisons-only': { type: 'boolean' } },
    allowPositionals: true,
  })
  assert.ok(positionals.length <= 1, 'Expected at most one baseline directory')
  const comparisonsOnly = values['comparisons-only']
  const sources = comparisonsOnly
    ? (await verifyComparisons(positionals[0])).sources
    : await verifyReports(positionals[0])
  console.log(
    comparisonsOnly ? 'Verified four comparisons only' : 'Verified all six performance reports',
    sources.before.revision,
    sources.after.revision,
  )
}
