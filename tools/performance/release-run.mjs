import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { checkRelease } from './budgets.mjs'
import { bundle, fingerprint, runtimeInfo } from './runtime.mjs'
import { summarize } from './scale.mjs'

export const releaseFiles = [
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
  let stroke, down, move, up, start
  function mouse(e, buttons, y) {
    if (
      !e.isTrusted ||
      !e.isPrimary ||
      e.pointerType !== 'mouse' ||
      e.pointerId !== down?.pointerId ||
      e.buttons !== buttons ||
      e.clientX !== 100 ||
      e.clientY !== y
    )
      throw Error(`Unexpected ${e.type} for measured contact`)
  }
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (stroke && !stroke.mouseup) throw Error('Overlapping presses')
      down = e
      mouse(e, 1, 30)
      stroke = { steps: [], end: [] }
      move = undefined
      up = undefined
      strokes.push(stroke)
    },
    true,
  )
  window.addEventListener(
    'pointermove',
    (e) => {
      if (!e.buttons && e.isTrusted && (!stroke || stroke.mouseup)) return
      mouse(e, 1, 60 + 30 * stroke.steps.length)
      move = e
    },
    true,
  )
  window.addEventListener(
    'pointerup',
    (e) => {
      mouse(e, 0, 150)
      if (up || stroke.steps.length !== 4) throw Error('Duplicate or early pointerup')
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
        if (e.id !== down.pointerId || e.name !== 'pan') throw Error('Wrong gesture contact')
        if (e.phase === 'end') {
          stroke.end.push(e.translation.y)
          stroke.duringRelease = e.source === 'up' && up?.eventPhase > Event.NONE
        } else {
          if (e.source !== 'move' || !(move?.eventPhase > Event.NONE))
            throw Error('Expected a synchronous pointermove')
          stroke.steps.push(e.translation.y)
          move = undefined
        }
      },
    }),
  )
  window.addEventListener('pointerup', (e) => {
    stroke.ms = Number((performance.now() - start).toFixed(3))
    stroke.mouseup = e === up && stroke.end.length === 1
  })
  window.finish = () => {
    for (const binding of controls) binding.destroy()
    return strokes
  }
}
export async function measure(browser, script, count) {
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
      assert.deepEqual(errors, [])
    }
    const strokes = await page.evaluate(() => window.finish())
    assert.deepEqual(errors, [])
    checkRound(strokes)
    return strokes
  } finally {
    await page.close()
  }
}

function checkRound(strokes) {
  assert.equal(strokes.length, 20)
  for (const stroke of strokes) checkStroke(stroke)
}

function times(rounds) {
  assert.equal(rounds.length, 4)
  return summarize(
    rounds.map((strokes) => {
      checkRound(strokes)
      return { work: strokes.map((s) => s.ms) }
    }),
  )
}

async function verifySamples(report, sources) {
  assert.deepEqual(report.sources, sources)
  assert.equal(report.workloadSha256, await fingerprint(releaseFiles))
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

export async function verifyReleases(report, sources) {
  await verifySamples(report, sources)
  for (const result of report.results) checkRelease(result)
}

async function run(before, after) {
  const workloadSha256 = await fingerprint(releaseFiles)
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
      workloadSha256,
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
    // Preserve slow but valid samples for diagnosis. Publication applies budgets.
    await verifySamples(report, {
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
