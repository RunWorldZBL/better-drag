import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { bundle, fingerprint, runtimeInfo } from './runtime.mjs'
import { summarize } from './scale.mjs'

const files = [
  'tools/performance/release-run.mjs',
  'tools/performance/runtime.mjs',
  'tools/performance/scale.mjs',
  'pnpm-lock.yaml',
]
const counts = [1, 100, 1000, 10000]
const viewport = { width: 900, height: 600 }

export function checkStroke({ ms, steps, end, duringRelease, mouseup }) {
  assert.ok(Number.isFinite(ms) && ms >= 0)
  assert.deepEqual(steps, [30, 60, 90, 120])
  assert.deepEqual(end, [120])
  assert.equal(duringRelease, true)
  assert.equal(mouseup, true)
}

function install(count) {
  const nodes = [document.querySelector('main')]
  for (let i = 1; i < count; i++)
    nodes.push(document.body.appendChild(document.createElement('div')))
  const strokes = []
  let stroke, up, start
  window.addEventListener(
    'pointerdown',
    () => {
      stroke = { steps: [], end: [] }
      up = undefined
      strokes.push(stroke)
    },
    true,
  )
  window.addEventListener(
    'pointerup',
    (e) => {
      up = e
      start = performance.now()
    },
    true,
  )
  const controls = nodes.map((node, i) =>
    window.library.gestures(node, {
      recognizers: ['pan'],
      onGesture(e) {
        if (i !== 0 || e.phase === 'cancel') throw Error('Unexpected recipient or cancellation')
        if (e.phase === 'end') {
          stroke.end.push(e.translation.y)
          stroke.duringRelease = up?.eventPhase > Event.NONE
        } else stroke.steps.push(e.translation.y)
      },
    }),
  )
  window.addEventListener('pointerup', (e) => {
    stroke.ms = Number((performance.now() - start).toFixed(3))
    stroke.mouseup = e === up && e.isTrusted && e.pointerType === 'mouse'
  })
  window.finish = () => {
    for (const binding of controls) binding.destroy()
    return strokes
  }
}
async function measure(browser, script, count) {
  const errors = []
  const page = await browser.newPage({ viewport, offline: true })
  page.on('pageerror', (e) => errors.push(e.message))
  try {
    await page.setContent(
      '<!doctype html><style>body{margin:0}main{width:320px;height:500px}</style><main></main>',
    )
    await page.addScriptTag({ content: script })
    await page.evaluate(install, count)
    for (let i = 0; i < 20; i++) {
      await page.mouse.move(100, 30)
      await page.mouse.down()
      await page.mouse.move(100, 150, { steps: 4 })
      await page.mouse.up()
    }
    const strokes = await page.evaluate(() => window.finish())
    assert.deepEqual(errors, [])
    return strokes
  } finally {
    await page.close()
  }
}
function times(rounds) {
  assert.equal(rounds.length, 4)
  return summarize(
    rounds.map((strokes) => {
      assert.equal(strokes.length, 20)
      for (const stroke of strokes) checkStroke(stroke)
      return { work: strokes.map((s) => s.ms) }
    }),
  )
}

export async function verifyReleases(report, sources) {
  assert.deepEqual(report.sources, sources)
  assert.equal(report.workloadSha256, await fingerprint(files))
  assert.deepEqual(report.environment.viewport, viewport)
  assert.equal(report.environment.headless, true)
  assert.deepEqual(
    report.results.map((r) => r.count),
    counts,
  )
  assert.ok(Number.isFinite(Date.parse(report.recordedAt)))
  for (const result of report.results)
    for (const side of ['before', 'after']) {
      const { rounds, ...summary } = result[side]
      assert.deepEqual(summary, times(rounds))
    }
}

async function run(before, after) {
  const sources = { before: await runtimeInfo(before), after: await runtimeInfo(after) }
  const scripts = {
    before: await bundle(before, 'gestures'),
    after: await bundle(after, 'gestures'),
  }
  const browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  try {
    const report = {
      sources,
      recordedAt: new Date().toISOString(),
      workloadSha256: await fingerprint(files),
      environment: {
        os: process.platform,
        arch: process.arch,
        node: process.version,
        chrome: browser.version(),
        headless: true,
        viewport,
      },
      results: [],
    }
    for (const count of counts) {
      const item = { count, before: { rounds: [] }, after: { rounds: [] } }
      const order = ['before', 'after']
      for (let i = 0; i < 4; i++) {
        for (const name of order)
          item[name].rounds.push(await measure(browser, scripts[name], count))
        order.reverse()
      }
      for (const name of order) Object.assign(item[name], times(item[name].rounds))
      report.results.push(item)
      console.error('Measured releases', count, item.before.p50, item.after.p50)
    }
    await verifyReleases(report, {
      before: await runtimeInfo(before),
      after: await runtimeInfo(after),
    })
    return report
  } finally {
    await browser.close()
  }
}

if (import.meta.main) {
  const [baseline, candidate, path] = process.argv.slice(2)
  assert.ok(baseline && candidate && path, 'Expected baseline, candidate and output paths')
  await writeFile(path, `${JSON.stringify(await run(baseline, candidate))}\n`, { flag: 'wx' })
}
