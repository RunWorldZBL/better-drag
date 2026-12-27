import assert from 'node:assert/strict'
import { writeFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright-core'
import { mount } from '../../tests/performance/scale-page.mjs'
import { bundle, fingerprint, runtimeInfo } from './runtime.mjs'
import { cases, path, summarize, validateTrial } from './scale.mjs'

const viewport = { width: 800, height: 840 }
const html = (kind) => `<!doctype html><style>
body{margin:0;display:flex;gap:40px}
main{position:relative;width:320px;height:800px;overflow:hidden}
article{position:absolute;top:0;width:${kind === 'grid' ? 80 : 320}px;height:40px;touch-action:none}
</style><main></main>`

export async function trial(browser, test, script, steps) {
  const errors = []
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
  'tools/performance/scale-run.mjs',
  'tools/performance/scale.mjs',
  'tools/performance/runtime.mjs',
  'tests/performance/scale-page.mjs',
  'pnpm-lock.yaml',
]

/** Compare optional baseline and current runtime in alternating order, never mix two browsers. */
export async function benchmark({ quick = false, baseline } = {}) {
  const roots = baseline ? { before: baseline, after: '.' } : { after: '.' }
  const sources = {}
  const scripts = {}
  const workloadSha256 = await fingerprint(scaleFiles)
  for (const [label, root] of Object.entries(roots)) {
    sources[label] = await runtimeInfo(root)
    scripts[label] = {}
    for (const entry of ['web', 'gestures', 'dnd'])
      scripts[label][entry] = await bundle(root, entry)
  }
  const steps = quick ? 12 : 96
  const rounds = quick ? 1 : 4
  const browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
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
    scenarios: [],
  }
  try {
    for (const test of cases) {
      const row = { ...test }
      const which = test.kind === 'pan' ? 'gestures' : test.kind === 'drag' ? 'web' : 'dnd'
      const entries = Object.keys(roots)
      for (const key of entries) row[key] = { rounds: [] }
      for (let r = 0; r < rounds; r++) {
        for (const key of entries) {
          try {
            row[key].rounds.push(await trial(browser, test, scripts[key][which], steps))
          } catch (error) {
            throw new Error(`${test.kind} / ${test.count} / ${key} round ${r + 1}`, {
              cause: error,
            })
          }
        }
        entries.reverse()
      }
      for (const key of entries) Object.assign(row[key], summarize(row[key].rounds))
      report.scenarios.push(row)
    }
  } finally {
    await browser.close()
  }
  for (const [label, root] of Object.entries(roots))
    assert.deepEqual(sources[label], await runtimeInfo(root))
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
