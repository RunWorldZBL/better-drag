import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { writeFile } from 'node:fs/promises'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright-core'
import { bounds, markup, start } from '../../tests/performance/panel-page.mjs'
import { analyzePanel, validateScreen } from './display.mjs'
import { bundle, fingerprint, runtimeInfo } from './runtime.mjs'

export const panelFiles = [
  'tools/performance/Screen.swift',
  'tools/performance/display.mjs',
  'tools/performance/panel-run.mjs',
  'tools/performance/runtime.mjs',
  'tools/performance/scale.mjs',
  'tests/performance/panel-page.mjs',
  'pnpm-lock.yaml',
]
export const tasks = ['blank', 'native', 'drag', 'pan', 'list']

async function createBundles(root) {
  return {
    drag: await bundle(root, 'web'),
    pan: await bundle(root, 'gestures'),
    list: await bundle(root, 'dnd'),
  }
}
const executable = process.env.CHROME_PATH
  ? { executablePath: process.env.CHROME_PATH }
  : { channel: 'chrome' }
async function measure(page, script, config) {
  await page.goto('about:blank')
  await page.setContent(markup)
  if (script) await page.addScriptTag({ content: script })
  const initial = await page.evaluate(bounds)
  await page.evaluate(start, config)
  await page.mouse.move(100, 23)
  await page.mouse.down()
  await page.mouse.move(100, 263, { steps: 60 })
  await page.mouse.up()
  const run = await page.evaluate(() => window.stopMeasurement())
  assert.deepEqual(await page.evaluate(bounds), initial, 'window moved or was hidden during test')
  return { run, window: initial }
}

export async function dryRun() {
  const scripts = await createBundles('.')
  const browser = await chromium.launch(executable)
  try {
    const page = await browser.newPage({ offline: true })
    const rows = []
    for (const task of tasks) {
      const { run } = await measure(page, scripts[task], {
        task,
        frames: 12,
        index: 1,
        total: 1,
        title: task,
      })
      rows.push({ task, run })
    }
    return rows
  } finally {
    await browser.close()
  }
}

// This script never changes display settings. Only a matching, visible macOS
// display with a read-only native probe can produce a panel result.
const probe = () =>
  JSON.parse(execFileSync('.artifacts/display-probe', { encoding: 'utf8', timeout: 15000 }))
export async function panel(hz, baseline) {
  assert.equal(process.platform, 'darwin')
  assert.ok([60, 120, 144].includes(hz))
  assert.ok(baseline)
  const sources = { before: await runtimeInfo(baseline), after: await runtimeInfo() }
  const workloadSha256 = await fingerprint(panelFiles)
  const scripts = { before: await createBundles(baseline), after: await createBundles('.') }
  const before = probe()
  const browser = await chromium.launch({
    ...executable,
    headless: false,
    args: ['--window-position=120,90', '--window-size=1024,800'],
  })
  try {
    const page = await browser.newPage({ viewport: null, offline: true })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.bringToFront()
    const scenarios = tasks.flatMap((task) =>
      (task === 'blank' || task === 'native' ? ['control'] : ['before', 'after']).map(
        (version) => ({ task, version, runs: [] }),
      ),
    )
    const win = await page.evaluate(bounds)
    validateScreen(hz, before, win)
    const schedule = [...scenarios, ...[...scenarios].reverse()]
    const recordedAt = new Date().toISOString()
    for (const [index, row] of schedule.entries()) {
      const { task, version } = row
      const { run, window } = await measure(page, scripts[version]?.[task], {
        task,
        frames: 120,
        primary: win,
        index: index + 1,
        total: schedule.length,
        title: `${hz} Hz · ${task} · ${index + 1} / ${schedule.length}`,
      })
      assert.deepEqual(window, win)
      row.runs.push(run)
      console.error('Measured', hz, task, version, index + 1, 'of', schedule.length)
    }
    const after = probe()
    validateScreen(hz, after, win)
    assert.equal(before.pixelsWide, after.pixelsWide)
    assert.equal(before.pixelsHigh, after.pixelsHigh)
    assert.deepEqual(errors, [])
    for (const entry of scenarios) Object.assign(entry, analyzePanel(entry.task, hz, entry.runs))
    assert.deepEqual(sources.before, await runtimeInfo(baseline))
    assert.deepEqual(sources.after, await runtimeInfo())
    assert.equal(workloadSha256, await fingerprint(panelFiles))
    return {
      recordedAt,
      workloadSha256,
      sources,
      hz,
      screen: { before, after, window: win },
      environment: {
        os: process.platform,
        arch: process.arch,
        node: process.version,
        chrome: browser.version(),
        headless: false,
      },
      scenarios,
    }
  } finally {
    await browser.close()
  }
}
if (import.meta.main) {
  const { values } = parseArgs({
    options: { hz: { type: 'string' }, baseline: { type: 'string' }, output: { type: 'string' } },
  })
  assert.ok(values.output, 'Provide --output <file> for this run')
  const data = await panel(Number(values.hz), values.baseline)
  await writeFile(values.output, `${JSON.stringify(data)}\n`, { flag: 'wx' })
}
