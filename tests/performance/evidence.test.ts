import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import type { Reports } from '../../tools/performance/evidence.ts'

function read<K extends keyof Reports>(name: K): Reports[K] {
  return JSON.parse(readFileSync(`reports/${name}.json`, 'utf8'))
}
function at<T>(rows: T[], index: number) {
  const value = rows.at(index)
  assert.ok(value !== undefined, `Missing fixture at ${index}`)
  return value
}

test('stored scale samples cannot be replaced by a favourable percentile', async () => {
  const { verifyPair } = await import('../../tools/performance/evidence.ts')
  const row = { kind: 'list' as const, count: 100 }
  const trial = {
    work: [0, 0.1, 0.2, 0.6],
    positions: [11, 17, 11, 5],
    drop: 5,
    target: 0,
    stale: 0,
    startMs: 2,
    mountMs: 1,
    destroyMs: 1,
  }
  const side = { rounds: [trial], samples: 4, p50: 0.1, p95: 0.6, p99: 0.6 }
  const pair = { ...row, before: side, after: side }
  verifyPair(pair, 1, 4)
  for (const change of [
    { p95: 0.1 },
    { samples: 120 },
    { rounds: [{ ...trial, drop: 4 }] },
    { rounds: [trial, trial] },
  ])
    assert.throws(() => verifyPair({ ...pair, after: { ...side, ...change } }, 1, 4))
})

test('an archived screen mode requires both native observations and every browser scenario', async () => {
  const { verifyPanels } = await import('../../tools/performance/evidence.ts')
  const panels = read('display')
  const sources = at(panels, 0).sources
  await verifyPanels(panels, sources)
  const changes: ((p: Reports['display']) => void)[] = [
    (p) => p.splice(1, 1),
    (p) => (at(p, 2).screen.after.modeHz = 60),
    (p) => at(p, 2).screen.before.pixelsWide++,
    (p) => (at(p, 1).screen.window.focused = false),
    (p) => at(p, 0).scenarios.splice(0, 1),
    (p) => at(at(p, 1).scenarios, 0).frames.late++,
    (p) => at(at(at(p, 0).scenarios, 0).runs, 1).work.pop(),
    (p) => (at(at(at(p, 1).scenarios, 1).runs, 0).releases = []),
    (p) => (at(p, 1).sources.after.revision = 'f'.repeat(40)),
  ]
  for (const change of changes) {
    const copy = structuredClone(panels)
    change(copy)
    await assert.rejects(verifyPanels(copy, sources))
  }
})

test('a rewritten measurement must match the entire tree and belong to the tested history', async () => {
  const { verifyArchivedAncestor } = await import('../../tools/performance/archive.ts')
  // The v1.0.0 release merge and its second parent are two real commits with the same tree.
  const release = '3a83b4722330d94fd7d9d54d7e7fe478898e961d'
  const equivalent = `${release}^2`
  const previous = `${release}^1`
  verifyArchivedAncestor(release, equivalent, equivalent)
  verifyArchivedAncestor(previous, 'not-needed-on-original-history', release)
  assert.throws(() => verifyArchivedAncestor(release, previous, equivalent), /tree mismatch/)
  assert.throws(() => verifyArchivedAncestor(release, equivalent, previous), /not an ancestor/)
  assert.throws(() => verifyArchivedAncestor('missing-revision', equivalent, equivalent))
})

test('publishing evidence requires the same measured pair across performance jobs', async () => {
  const { verifyScale } = await import('../../tools/performance/evidence.ts')
  const good = read('scale')
  await verifyScale(good)
  const changes: ((p: Reports['scale']) => void)[] = [
    (p) => (p.sources.after.revision = '416cebaadf3bcfd97dbc56961a7df31025655eb2'),
    (p) => (p.sources.after.version = p.sources.before.version),
    (p) => (p.sources.before.version = p.sources.after.version),
    (p) => (p.sources.before.runtimeSha256 = p.sources.after.runtimeSha256),
    (p) => (p.sources.before.clean = false),
    (p) => (p.sources.before.revision = p.sources.after.revision),
    (p) => (p.sources.after.runtimeSha256 = p.sources.before.runtimeSha256),
    (p) => (p.sources.after.clean = false),
    (p) => p.scenarios.splice(1, 1),
    (p) => (p.scenarios[1] = at(p.scenarios, 0)),
    (p) => (p.workloadSha256 = '0'.repeat(64)),
    (p) => (p.mode = 'quick'),
    (p) => at(at(p.scenarios, 0).before.rounds, 0).positions.pop(),
    (p) => (at(p.scenarios, 1).after.p95 += 0.1),
  ]
  for (const mutate of changes) {
    const invalid = structuredClone(good)
    mutate(invalid)
    await assert.rejects(verifyScale(invalid))
  }
})

test('open-source comparisons use the same releases, keep all workload groups and require a valid end', async () => {
  const { verifyPeers } = await import('../../tools/performance/evidence.ts')
  const data = read('comparison')
  const { sources } = read('scale')
  verifyPeers(data, sources)
  const changes: ((p: Reports['comparison']) => void)[] = [
    (p) => (p.subjects.candidate.revision = p.subjects.baseline.revision),
    (p) => (p.subjects.baseline.sourceDigest = p.subjects.candidate.sourceDigest),
    (p) => (p.subjects.baseline.version = p.subjects.candidate.version),
    (p) => (p.methodDigest = 'f'.repeat(64)),
    (p) => (p.quick = true),
    (p) => (at(p.runs, 0).releases = 0),
    (p) => at(p.runs, 3).samples.pop(),
    (p) => (at(p.summary, 0).p95 = 999),
    (p) => (p.subjects.interactjs.version = '0.0.0'),
    (p) => (at(p.runs, -1).cpuRate = 1),
  ]
  for (const change of changes) {
    const x = structuredClone(data)
    change(x)
    assert.throws(() => verifyPeers(x, sources))
  }
})

test('matching historical reports cannot certify the new release', async () => {
  const { verifyScale, verifyPeers } = await import('../../tools/performance/evidence.ts')
  const historical = <K extends 'scale' | 'comparison'>(name: K): Reports[K] =>
    JSON.parse(
      execFileSync(
        'git',
        ['show', `d137f3b7ad88811d8c305665723cc8940c6c00f7:reports/${name}.json`],
        { encoding: 'utf8' },
      ),
    )
  const scale = historical('scale')
  const comparison = historical('comparison')
  assert.throws(() => verifyPeers(comparison, scale.sources), /baseline/)
  await assert.rejects(verifyScale(scale), /baseline/)
})

test('the complete report suite ties the release, sources, devices and scenarios together', async () => {
  const { verifyReports } = await import('../../tools/performance/evidence.ts')
  const { before, after } = await verifyReports()
  assert.notEqual(before.version, after.version)
  assert.notEqual(before.revision, after.revision)
})

test('a fast pan cannot hide stalled mounting or disposal across four paired rounds', async () => {
  const { verifyPair } = await import('../../tools/performance/evidence.ts')
  function side(times: number[]) {
    const rounds = times.map((ms) => ({
      work: [0.1, 0.2, 0.2, 0.1],
      positions: [400, 640, 400, 160],
      drop: 160,
      target: 0,
      stale: 0,
      startMs: 0.5,
      mountMs: ms,
      destroyMs: ms,
    }))
    return { rounds, samples: 16, p50: 0.1, p95: 0.2, p99: 0.2 }
  }
  for (const count of [1000, 10000]) {
    const row = {
      kind: 'pan' as const,
      count,
      before: side([9, 10, 10, 11]),
      after: side([9, 7, 6, 8]), // Median 7.5, exactly a 25% reduction.
    }
    verifyPair(row, 4, 4)
    const inflated = {
      ...row,
      before: side([5000, 5000, 5000, 5000]),
      after: side([1300, 1300, 1300, 1300]),
    }
    assert.throws(() => verifyPair(inflated, 4, 4), /mountMs/)
    for (const field of ['mountMs', 'destroyMs'] as const) {
      for (const costs of [
        [10, 10, 10, 10],
        [6, 7, 8.2, 10],
        [0, 0, 0, 0],
      ]) {
        const copy = structuredClone(row)
        for (const [i, round] of copy.after.rounds.entries()) round[field] = at(costs, i)
        assert.throws(() => verifyPair(copy, 4, 4), new RegExp(field))
      }
    }
  }
})

test('baseline and soak reports must match the current sources and comparison environment', async () => {
  const { verifyStandalone } = await import('../../tools/performance/evidence.ts')
  const performance = read('performance')
  const soak = read('soak')
  const { environment } = read('scale')
  await verifyStandalone(performance, soak, environment)
  const changes: ((p: Reports['performance'], s: Reports['soak']) => void)[] = [
    (p) => Object.assign(p, { recordedAt: null }),
    (p) => (p.environment.viewport = [1, 2]),
    (p) => Object.assign(p.chrome.mouse[2].captureToBubbleMs, { median: 100, p95: 0.1, max: null }),
    (p) => (p.sourceDigest = '0'.repeat(64)),
    (p) => (p.environment.arch = 'different-arch'),
    (p) => {
      Object.assign(p.environment, { chrome: p.chrome.version })
      p.chrome.version = '1.0.0'
      p.compatibility[0].version = '1.0.0'
    },
    (_, s) => (s.environment.node = 'v0.1.0'),
    (_, s) => (s.baseline.cycles = 123),
    (_, s) => (s.disposed.cycles = 0),
    (_, s) => (s.environment.chrome = '1.0.0'),
    (_, s) => (s.sourceDigest = '0'.repeat(64)),
    (_, s) => s.samples.pop(),
  ]
  for (const change of changes) {
    const p = structuredClone(performance),
      s = structuredClone(soak)
    change(p, s)
    await assert.rejects(verifyStandalone(p, s, environment))
  }
})

test('the slim preview preserves the measured dev.4 runtime without the old CDN shortcuts', async () => {
  const { verifyPromotion, verifyPeers } = await import('../../tools/performance/evidence.ts')
  const { sources } = read('scale')
  type Manifest = Parameters<typeof verifyPromotion>[1]
  const original: Manifest = JSON.parse(
    execFileSync('git', ['show', `${sources.after.revision}:publish.json`], { encoding: 'utf8' }),
  )
  const current: Manifest = JSON.parse(readFileSync('publish.json', 'utf8'))
  assert.equal(current.version, '1.1.0-dev.1')
  verifyPromotion(sources.after, original, current)
  for (const change of [
    { name: 'other' },
    { version: '1.0.1' },
    { version: '1.1.0-dev.0' },
    { unpkg: original.unpkg },
    { jsdelivr: original.jsdelivr },
    { homepage: 'https://example.org/' },
    { description: 'unverified' },
    { keywords: ['unverified'] },
    { peerDependencies: original.peerDependencies },
    { peerDependenciesMeta: original.peerDependenciesMeta },
    {
      peerDependenciesMeta: {
        ...(current.peerDependenciesMeta as object),
        vue: { optional: false },
      },
    },
    { main: './different.js' },
    { dependencies: {} },
    { license: 'ISC' },
  ])
    assert.throws(() => verifyPromotion(sources.after, original, { ...current, ...change }))
  const peers = read('comparison')
  const before = structuredClone(peers)
  verifyPeers(peers, sources)
  assert.deepEqual(peers, before)
  for (const change of [{ version: current.version }, { revision: '0'.repeat(40) }]) {
    const modified = structuredClone(peers)
    Object.assign(modified.subjects.candidate, change)
    assert.throws(() =>
      verifyPeers(modified, { ...sources, after: { ...sources.after, ...change } }),
    )
  }
})

test('a current runner fingerprint cannot be substituted into the published display data', async () => {
  const { verifyPanels } = await import('../../tools/performance/evidence.ts')
  const { panelFiles } = await import('../../tools/performance/panel-run.ts')
  const { fingerprint } = await import('../../tools/performance/runtime.ts')
  const panels = read('display')
  const current = await fingerprint(panelFiles)
  for (const panel of panels) panel.workloadSha256 = current
  await assert.rejects(verifyPanels(panels, read('scale').sources), /workload digest/i)
})
