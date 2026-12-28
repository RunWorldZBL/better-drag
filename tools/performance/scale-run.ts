import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { type Browser, chromium } from 'playwright-core'
import { mount, type ScaleWindow } from '../../tests/performance/scale-page.ts'
import {
  bundle,
  type Environment,
  fingerprint,
  type RuntimeInfo,
  runtimeInfo,
  type Sources,
} from './runtime.ts'
import {
  cases,
  path,
  type ScaleCase,
  type ScalePair,
  type ScaleResult,
  type ScaleTrial,
  summarize,
  validateTrial,
} from './scale.ts'

declare const window: ScaleWindow

export type ScaleReport = {
  mode: 'quick' | 'full'
  recordedAt: string
  workloadSha256: string
  sources: Sources
  environment: Environment & { viewport: typeof viewport }
  steps: number
  rounds: number
  scenarios: ScalePair[]
}

const viewport = { width: 800, height: 840 }
const html = (kind: ScaleCase['kind']) => `<!doctype html><style>
body{margin:0;display:flex;gap:40px}
main{position:relative;width:320px;height:800px;overflow:hidden}
article{position:absolute;top:0;width:${kind === 'grid' ? 80 : 320}px;height:40px;touch-action:none}
</style><main></main>`

export async function trial(browser: Browser, test: ScaleCase, script: string, steps: number) {
  const errors: string[] = []
  const page = await browser.newPage({ viewport, offline: true })
  page.on('pageerror', (e) => errors.push(e.message))
  try {
    await page.setContent(html(test.kind))
    await page.addScriptTag({ content: script })
    await page.evaluate(mount, test)
    await page.mouse.move(path.x, path.down)
    await page.mouse.down()
    const x = path.x + (test.kind === 'cross' ? path.column : 0)
    await page.mouse.move(x, path.start, { steps: 8 })
    await page.evaluate(() => window.measure())
    await page.mouse.move(x, path.turn, { steps: steps / 2 })
    await page.mouse.move(x, path.start, { steps: steps / 2 })
    await page.mouse.up()
    const trace = await page.evaluate(() => window.finish())
    assert.deepEqual(errors, [])
    validateTrial(test, steps, trace)
    return trace
  } finally {
    await page.close()
  }
}

export const scaleFiles = [
  'tools/performance/scale-run.ts',
  'tools/performance/scale.ts',
  'tools/performance/runtime.ts',
  'tests/performance/scale-page.ts',
  'pnpm-lock.yaml',
]

/** Compare optional baseline and current runtime in alternating order, never mix two browsers. */
export async function benchmark({
  quick = false,
  baseline,
}: {
  quick?: boolean
  baseline?: string
} = {}) {
  const workloadSha256 = await fingerprint(scaleFiles)
  const sources: { before?: RuntimeInfo; after: RuntimeInfo } = {
    ...(baseline && { before: await runtimeInfo(baseline) }),
    after: await runtimeInfo(),
  }
  async function build(root: string) {
    return {
      web: await bundle(root, 'web'),
      gestures: await bundle(root, 'gestures'),
      dnd: await bundle(root, 'dnd'),
    }
  }
  const before = baseline ? await build(baseline) : undefined
  const after = await build('.')
  const steps = quick ? 12 : 96
  const rounds = quick ? 1 : 4
  const browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  const scenarios: (ScaleCase & { before?: ScaleResult; after: ScaleResult })[] = []
  const report = {
    mode: quick ? 'quick' : 'full',
    recordedAt: new Date().toISOString(),
    workloadSha256,
    sources,
    environment: {
      os: process.platform,
      arch: process.arch,
      node: process.version,
      chrome: browser.version(),
      viewport,
      headless: true,
    },
    steps,
    rounds,
    scenarios,
  }
  try {
    for (const test of cases) {
      const which = test.kind === 'pan' ? 'gestures' : test.kind === 'drag' ? 'web' : 'dnd'
      const candidate: ScaleTrial[] = []
      const base: ScaleTrial[] = []
      const entries = [
        ...(before ? [{ key: 'before', script: before[which], samples: base }] : []),
        { key: 'after', script: after[which], samples: candidate },
      ]
      for (let r = 0; r < rounds; r++) {
        for (const { key, script, samples } of entries) {
          try {
            samples.push(await trial(browser, test, script, steps))
          } catch (error) {
            throw new Error(`${test.kind} / ${test.count} / ${key} round ${r + 1}`, {
              cause: error,
            })
          }
        }
        entries.reverse()
      }
      scenarios.push({
        ...test,
        ...(before && { before: { rounds: base, ...summarize(base) } }),
        after: { rounds: candidate, ...summarize(candidate) },
      })
    }
  } finally {
    await browser.close()
  }
  if (baseline) assert.deepEqual(sources.before, await runtimeInfo(baseline))
  assert.deepEqual(sources.after, await runtimeInfo())
  assert.equal(workloadSha256, await fingerprint(scaleFiles))
  return report
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      quick: { type: 'boolean' },
      baseline: { type: 'string' },
      output: { type: 'string' },
    },
  })
  const report = await benchmark(values)
  const data = `${JSON.stringify(report)}\n`
  if (values.output) await writeFile(values.output, data)
  else process.stdout.write(data)
}
