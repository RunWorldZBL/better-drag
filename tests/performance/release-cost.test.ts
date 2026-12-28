import assert from 'node:assert/strict'
import test from 'node:test'
import type { ReleaseReport, ReleaseResult } from '../../tools/performance/release-run.ts'
import type { Sources } from '../../tools/performance/runtime.ts'

function firstRound(report: ReleaseReport, side: 'before' | 'after') {
  const round = report.results[0]?.[side].rounds[0]
  assert.ok(round)
  return round
}

test('release timing rejects premature, duplicated and missing pointerup notifications', async () => {
  const { checkStroke } = await import('../../tools/performance/release-run.ts')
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
  const { verifyReleases } = await import('../../tools/performance/release-run.ts')
  const { sources }: { sources: Sources } = JSON.parse(readFileSync('reports/scale.json', 'utf8'))
  const report: ReleaseReport = JSON.parse(readFileSync('reports/release-cost.json', 'utf8'))
  await verifyReleases(report, sources)
  const mutations: ((x: ReleaseReport) => void)[] = [
    (x) => {
      const stroke = firstRound(x, 'after')[1]
      assert.ok(stroke)
      stroke.duringRelease = false
    },
    (x) => firstRound(x, 'before').shift(),
    (x) => (x.sources.after.revision = 'a'.repeat(40)),
    (x) => {
      const last = x.results[3]
      assert.ok(last)
      last.after.p50 += 2
    },
    (x) => (x.workloadSha256 = '0'.repeat(64)),
  ]
  for (const mutate of mutations) {
    const broken = structuredClone(report)
    mutate(broken)
    await assert.rejects(verifyReleases(broken, sources))
  }
})

test('real mouse release cannot mask an injected pointerup or an end for another contact', async (t) => {
  const { chromium } = await import('playwright-core')
  const { bundle } = await import('../../tools/performance/runtime.ts')
  const { measure, checkStroke } = await import('../../tools/performance/release-run.ts')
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
  const { verifyReleases, releaseFiles } = await import('../../tools/performance/release-run.ts')
  const { fingerprint } = await import('../../tools/performance/runtime.ts')
  const report: ReleaseReport = JSON.parse(readFileSync('reports/release-cost.json', 'utf8'))
  report.workloadSha256 = await fingerprint(releaseFiles)
  const sources = structuredClone(report.sources)
  // Test-only uniform timings make all three nearest ranks unambiguous.
  function set(row: ReleaseResult, before: number, after: number) {
    for (const [side, ms] of [
      [row.before, before],
      [row.after, after],
    ] as const) {
      for (const stroke of side.rounds.flat()) stroke.ms = ms
      Object.assign(side, { p50: ms, p95: ms, p99: ms })
    }
  }
  const [one, hundred, thousand, tenThousand] = report.results
  assert.ok(one && hundred && thousand && tenThousand)
  set(one, 0.1, 0.3)
  set(hundred, 0.2, 0.4)
  set(thousand, 1.4, 1)
  set(tenThousand, 11.5, 4.6)
  await verifyReleases(report, sources, 'current')
  for (const [row, before, after] of [
    [one, 0.1, 0.4],
    [hundred, 0.2, 0.5],
    [thousand, 0.9, 0.8],
    [thousand, 2, 1.1],
    [tenThousand, 4.6, 4.6],
    [tenThousand, 20, 4.7],
    [tenThousand, 10, 0],
  ] as const) {
    const copy = structuredClone(report)
    const result = copy.results.find((r) => r.count === row.count)
    assert.ok(result)
    set(result, before, after)
    await assert.rejects(verifyReleases(copy, sources, 'current'), /release P95/)
  }
})
