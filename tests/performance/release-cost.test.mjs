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

test('real mouse release cannot mask an injected pointerup or an end for another contact', async (t) => {
  const { chromium } = await import('playwright-core')
  const { bundle } = await import('../../tools/performance/runtime.mjs')
  const { measure, checkStroke } = await import('../../tools/performance/release-run.mjs')
  const browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  t.after(() => browser.close())
  const script = await bundle('.', 'gestures')
  const strokes = await measure(browser, script, 1)
  assert.equal(strokes.length, 20)
  for (const stroke of strokes) checkStroke(stroke)

  // This extra up can end the gesture at exactly the right position before
  // Playwright sends its trusted up. The second event used to hide the first.
  const synthetic = `
    window.addEventListener('pointermove', e => {
      if (e.buttons === 1 && e.clientY === 150)
        e.target.dispatchEvent(new PointerEvent('pointerup', {
          bubbles: true, pointerType: 'mouse', pointerId: e.pointerId, isPrimary: true,
          clientX: e.clientX, clientY: e.clientY
        }))
    })`
  await assert.rejects(measure(browser, script + synthetic, 1), /pointerup/)
  const wrongId = `
    const gestures = window.library.gestures
    window.library = {gestures(el, options) {
      return gestures(el, {...options, onGesture(e) {
        options.onGesture(e.phase === 'end' ? {...e, id: e.id + 1} : e)
      }})
    }}`
  await assert.rejects(measure(browser, script + wrongId, 1), /contact/)
})

test('release gates require paired gains and dev.2 ceilings even with consistent raw times', async () => {
  const { readFileSync } = await import('node:fs')
  const { verifyReleases, releaseFiles } = await import('../../tools/performance/release-run.mjs')
  const { fingerprint } = await import('../../tools/performance/runtime.mjs')
  const report = JSON.parse(readFileSync('reports/release-cost.json', 'utf8'))
  report.workloadSha256 = await fingerprint(releaseFiles)
  const sources = structuredClone(report.sources)
  // Test-only uniform timings make all three nearest ranks unambiguous.
  function set(row, before, after) {
    for (const [side, ms] of [
      [row.before, before],
      [row.after, after],
    ]) {
      for (const stroke of side.rounds.flat()) stroke.ms = ms
      Object.assign(side, { p50: ms, p95: ms, p99: ms })
    }
  }
  const [one, hundred, thousand, tenThousand] = report.results
  set(one, 0.1, 0.3)
  set(hundred, 0.2, 0.4)
  set(thousand, 1.4, 1)
  set(tenThousand, 11.5, 4.6)
  await verifyReleases(report, sources)
  for (const [row, before, after] of [
    [one, 0.1, 0.4],
    [hundred, 0.2, 0.5],
    [thousand, 0.9, 0.8],
    [thousand, 2, 1.1],
    [tenThousand, 4.6, 4.6],
    [tenThousand, 20, 4.7],
    [tenThousand, 10, 0],
  ]) {
    const copy = structuredClone(report)
    set(
      copy.results.find((r) => r.count === row.count),
      before,
      after,
    )
    await assert.rejects(verifyReleases(copy, sources), /release P95/)
  }
})
