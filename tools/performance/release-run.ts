import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { type Browser, chromium } from 'playwright-core'
import { verifyArchivedWorkload } from './archive.ts'
import { checkRelease } from './budgets.ts'
import {
  type Bindings,
  bundle,
  type Environment,
  fingerprint,
  runtimeInfo,
  type Sources,
} from './runtime.ts'
import { summarize } from './scale.ts'

type Stroke = {
  ms: number
  steps: number[]
  end: number[]
  duringRelease: boolean
  mouseup: boolean
}
type ReleaseSide = ReturnType<typeof summarize> & { rounds: Stroke[][] }
export type ReleaseResult = { count: number; before: ReleaseSide; after: ReleaseSide }
export type ReleaseReport = {
  sources: Sources
  recordedAt: string
  workloadSha256: string
  environment: Environment & { viewport: typeof viewport }
  results: ReleaseResult[]
}
declare const window: Window & { library: Pick<Bindings, 'gestures'>; finish(): Stroke[] }

export const releaseFiles = [
  'tools/performance/release-run.ts',
  'tools/performance/runtime.ts',
  'tools/performance/scale.ts',
  'pnpm-lock.yaml',
]
const counts = [1, 100, 1000, 10000]
const viewport = { width: 900, height: 600 }

export function checkStroke({
  ms,
  steps,
  end,
  duringRelease,
  mouseup,
}: Omit<Stroke, 'ms'> & { ms: number | null }) {
  assert.ok(ms !== null && Number.isFinite(ms) && ms >= 0)
  assert.deepEqual(steps, [30, 60, 90, 120])
  assert.deepEqual(end, [120])
  assert.equal(duringRelease, true)
  assert.equal(mouseup, true)
}

function install(count: number) {
  const main = document.querySelector('main')
  if (!main) throw Error('Missing measurement container')
  const nodes = [main]
  for (let i = 1; i < count; i++)
    nodes.push(document.body.appendChild(document.createElement('div')))
  const strokes: Stroke[] = []
  let stroke: Stroke
  let down: PointerEvent
  let move: PointerEvent | undefined
  let up: PointerEvent | undefined
  let start: number
  function mouse(e: PointerEvent, buttons: number, y: number) {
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
      stroke = { steps: [], end: [], ms: NaN, duringRelease: false, mouseup: false }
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
          stroke.duringRelease = e.source === 'up' && up !== undefined && up.eventPhase > Event.NONE
        } else {
          if (e.source !== 'move' || !move || move.eventPhase <= Event.NONE)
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
export async function measure(browser: Browser, script: string, count: number) {
  const errors: string[] = []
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

function checkRound(strokes: Stroke[]) {
  assert.equal(strokes.length, 20)
  for (const stroke of strokes) checkStroke(stroke)
}

function times(rounds: Stroke[][]) {
  assert.equal(rounds.length, 4)
  return summarize(
    rounds.map((strokes) => {
      checkRound(strokes)
      return { work: strokes.map((s) => s.ms) }
    }),
  )
}

function verifySamples(report: ReleaseReport, sources: Sources) {
  assert.deepEqual(report.sources, sources)
  assert.deepEqual(report.environment.viewport, viewport)
  assert.equal(report.environment.headless, true)
  assert.deepEqual(
    report.results.map((r) => r.count),
    counts,
  )
  assert.ok(Number.isFinite(Date.parse(report.recordedAt)))
  for (const result of report.results)
    for (const side of ['before', 'after'] as const) {
      const { rounds, ...summary } = result[side]
      assert.deepEqual(summary, times(rounds))
    }
}

export async function verifyReleases(
  report: ReleaseReport,
  sources: Sources,
  runner: 'archive' | 'current' = 'archive',
) {
  if (runner === 'archive') verifyArchivedWorkload(report.workloadSha256, releaseFiles)
  else assert.equal(report.workloadSha256, await fingerprint(releaseFiles))
  verifySamples(report, sources)
  for (const result of report.results) checkRelease(result)
}

async function run(before: string, after: string) {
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
    const report: ReleaseReport = {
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
      const rounds: Record<keyof Sources, Stroke[][]> = { before: [], after: [] }
      const order: (keyof Sources)[] = ['before', 'after']
      for (let i = 0; i < 4; i++) {
        for (const name of order) rounds[name].push(await measure(browser, scripts[name], count))
        order.reverse()
      }
      const item = {
        count,
        before: { rounds: rounds.before, ...times(rounds.before) },
        after: { rounds: rounds.after, ...times(rounds.after) },
      }
      report.results.push(item)
      console.error('Measured releases', count, item.before.p50, item.after.p50)
    }
    // Preserve slow but valid samples for diagnosis. Publication applies budgets.
    assert.equal(report.workloadSha256, await fingerprint(releaseFiles))
    verifySamples(report, {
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
