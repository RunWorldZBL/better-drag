import assert from 'node:assert/strict'
import test from 'node:test'

test('release timing rejects premature, duplicated and missing pointerup notifications', async () => {
  const { checkStroke } = await import('../../tools/performance/release-run.mjs')
  const event = {
    ms: 0.2,
    steps: [30, 60, 90, 120],
    end: [120],
    duringRelease: true,
    mouseup: true,
  }
  checkStroke(event)
  for (const patch of [
    { ms: null },
    { ms: -1 },
    { steps: [30, 60, 120] },
    { end: [] },
    { end: [120, 120] },
    { duringRelease: false },
    { mouseup: false },
  ]) {
    assert.throws(() => checkStroke({ ...event, ...patch }))
  }
})

test('a different source revision, missing release or altered median invalidates a release report', async () => {
  const { readFileSync } = await import('node:fs')
  const { verifyReleases } = await import('../../tools/performance/release-run.mjs')
  const read = (name) => JSON.parse(readFileSync(`reports/${name}.json`, 'utf8'))
  const { sources } = read('scale')
  const report = read('release-cost')
  await verifyReleases(report, sources)
  for (const mutate of [
    (x) => (x.results[0].after.rounds[0][1].duringRelease = false),
    (x) => x.results[0].before.rounds[0].shift(),
    (x) => (x.sources.after.revision = 'a'.repeat(40)),
    (x) => (x.results[3].after.p50 += 2),
  ]) {
    const broken = structuredClone(report)
    mutate(broken)
    await assert.rejects(verifyReleases(broken, sources))
  }
})
