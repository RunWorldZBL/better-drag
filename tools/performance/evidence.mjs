import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { parseArgs } from 'node:util'
import { verify } from '../../tests/comparisons/report.mjs'
import { sourceDigest } from '../measurement.mjs'
import { checkBaseline, checkLifecycle, checkPair } from './budgets.mjs'
import { analyzePanel, validateScreen } from './display.mjs'
import { panelFiles, tasks } from './panel-run.mjs'
import { verifyReleases } from './release-run.mjs'
import { fingerprint, runtimeInfo } from './runtime.mjs'
import { cases, summarize, validateTrial } from './scale.mjs'
import { scaleFiles } from './scale-run.mjs'
import { verifySoak } from './soak-evidence.mjs'

export function verifyPair(row, rounds, steps) {
  for (const results of [row.before, row.after]) {
    assert.equal(results.rounds.length, rounds)
    for (const trial of results.rounds) validateTrial(row, steps, trial)
    const { rounds: samples, ...summary } = results
    assert.deepEqual(summary, summarize(samples))
  }
  checkPair(row)
  checkLifecycle(row)
}

export async function verifyPanels(panels, sources) {
  const digest = await fingerprint(panelFiles)
  assert.deepEqual(
    panels.map((r) => r.hz),
    [60, 120, 144],
  )
  const primary = panels[0].screen.before
  const order = tasks.flatMap((task) =>
    (task === 'blank' || task === 'native' ? ['control'] : ['before', 'after']).map((version) => ({
      task,
      version,
    })),
  )
  for (const report of panels) {
    const { hz, screen, environment, scenarios } = report
    assert.equal(report.workloadSha256, digest)
    assert.ok(Number.isFinite(Date.parse(report.recordedAt)))
    assert.deepEqual(report.sources, sources)
    assert.equal(environment.headless, false)
    assert.equal(environment.os, 'darwin')
    assert.deepEqual(environment, panels[0].environment)
    for (const sample of [screen.before, screen.after]) {
      validateScreen(hz, sample, screen.window)
      for (const key of ['width', 'height', 'pixelsWide', 'pixelsHigh'])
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

export async function verifyScale(report) {
  assert.equal(report.mode, 'full')
  assert.ok(Number.isFinite(Date.parse(report.recordedAt)))
  assert.equal(report.environment.headless, true)
  assert.deepEqual(report.environment.viewport, { width: 800, height: 840 })
  assert.equal(report.rounds, 4)
  assert.equal(report.steps, 96)
  assert.equal(report.workloadSha256, await fingerprint(scaleFiles))
  const { before, after } = report.sources
  assert.deepEqual(before, baseline, 'Expected the released dev.3 baseline')
  const { version, runtimeSha256, clean } = await runtimeInfo()
  assert.equal(clean, true, 'Commit runtime changes before verifying evidence')
  assert.equal(version, '1.0.0-dev.4')
  assert.equal(after.version, version)
  assert.equal(after.runtimeSha256, runtimeSha256, 'Measurements do not match current code')
  assert.notEqual(after.runtimeSha256, baseline.runtimeSha256)
  assert.equal(after.clean, true)
  assert.match(after.revision, /^[a-f0-9]{40}$/)
  assert.notEqual(after.revision, baseline.revision)
  // In CI we fetch history. A duplicated label across every report still
  // has to identify an ancestor with the measured runtime and lockfile.
  execFileSync('git', ['merge-base', '--is-ancestor', baseline.revision, after.revision])
  execFileSync('git', ['merge-base', '--is-ancestor', after.revision, 'HEAD'])
  execFileSync('git', ['diff', '--quiet', 'HEAD', '--', 'pnpm-lock.yaml'])
  execFileSync('git', [
    'diff',
    '--quiet',
    after.revision,
    'HEAD',
    '--',
    'packages',
    'publish.json',
    'pnpm-lock.yaml',
  ])
  assert.deepEqual(
    report.scenarios.map(({ kind, count }) => ({ kind, count })),
    cases,
  )
  for (const row of report.scenarios) verifyPair(row, report.rounds, report.steps)
}

export function verifyPeers(report, sources, baselineDirectory) {
  assert.equal(report.quick, false)
  assert.deepEqual(sources.before, baseline, 'Expected the released dev.3 baseline')
  verify(report, baselineDirectory)
  for (const [name, ref] of [
    ['baseline', 'before'],
    ['candidate', 'after'],
  ]) {
    const subject = report.subjects[name]
    assert.equal(subject.revision, sources[ref].revision)
    assert.equal(subject.version, sources[ref].version)
    assert.equal(subject.license, 'MIT')
  }
  assert.equal(
    report.subjects.baseline.sourceDigest,
    'f6b134bb319509fd0b5046d8b681a2be099b7f30144ea47cebdecf8038dfa048',
  )
}

const load = (name) => JSON.parse(readFileSync(`reports/${name}.json`, 'utf8'))

function verifyEnvironment(report, expected, chrome = report.environment.chrome) {
  assert.equal(chrome, expected.chrome)
  for (const key of ['os', 'arch', 'node']) {
    assert.match(expected[key], /\S/)
    assert.equal(report.environment[key], expected[key])
  }
  assert.doesNotMatch(
    JSON.stringify(report),
    /file:\/\/|\/Users\/|\/home\/|[A-Za-z]:\\\\|127\.0\.0\.1|192\.168\./,
  )
}

async function verifyComparisons(baselineDirectory) {
  const scale = load('scale')
  const panels = load('display')
  const peers = load('comparison')
  const releases = load('release-cost')
  await verifyScale(scale)
  if (baselineDirectory) assert.deepEqual(await runtimeInfo(baselineDirectory), baseline)
  await verifyPanels(panels, scale.sources)
  verifyPeers(peers, scale.sources, baselineDirectory)
  await verifyReleases(releases, scale.sources)
  for (const report of [scale, peers, releases, ...panels])
    verifyEnvironment(report, scale.environment)
  return scale
}

export async function verifyStandalone(performance, soak, environment) {
  checkBaseline(performance)
  assert.equal(performance.environment.headless, true)
  assert.equal(performance.sourceDigest, await sourceDigest(), 'Benchmark sources changed')
  verifyEnvironment(performance, environment, performance.chrome.version)
  verifyEnvironment(soak, environment)
  await verifySoak(soak, true)
}

export async function verifyReports(baselineDirectory) {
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
