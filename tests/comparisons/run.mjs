import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright-core'
import { build } from 'vite'
import { html, mount } from './page.mjs'
import {
  maxError,
  metadata,
  plan,
  root,
  scenarios,
  summarize,
  verify,
  viewport,
} from './report.mjs'

async function bundle(adapter, source) {
  const result = await build({
    configFile: false,
    logLevel: 'error',
    define: { 'process.env.NODE_ENV': '"production"' },
    resolve: { alias: { subject: resolve(source, 'packages') } },
    build: {
      write: false,
      lib: { entry: resolve(import.meta.dirname, adapter), formats: ['iife'], name: 'Comparison' },
    },
  })
  return (Array.isArray(result) ? result[0] : result).output[0].code
}

async function replay(browser, code, { trace, cpuRate, cells, touch = false }) {
  const page = await browser.newPage({
    offline: true,
    hasTouch: touch,
    viewport,
    serviceWorkers: 'block',
  })
  const errors = []
  try {
    page.on('pageerror', (e) => errors.push(e.name))
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpuRate })
    // Use a secure context with an isolated clock. No server or external requests.
    await page.route('**/*', (route) =>
      route.request().isNavigationRequest()
        ? route.fulfill({
            body: html,
            contentType: 'text/html',
            headers: {
              'Cross-Origin-Opener-Policy': 'same-origin',
              'Cross-Origin-Embedder-Policy': 'require-corp',
            },
          })
        : route.abort(),
    )
    await page.goto('https://comparison.invalid/')
    assert.ok(await page.evaluate(() => window.crossOriginIsolated))
    await page.addScriptTag({ content: code })
    await page.evaluate(mount, { cells, touch })
    if (touch) {
      const send = (type, points) =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points })
      const contacts = (x) => [
        { id: 1, x: 40, y: 40 },
        { id: 2, x, y: 40 },
      ]
      await send('touchStart', contacts(100))
      for (const [x] of trace) await send('touchMove', contacts(x))
      await send('touchEnd', [])
    } else {
      await page.mouse.move(40, 40)
      await page.mouse.down()
      for (const [x, y] of trace) await page.mouse.move(x, y)
      await page.mouse.up()
    }
    return { cpuRate, errors, ...(await page.evaluate(() => window.result())) }
  } finally {
    await page.close()
  }
}

export async function measure({ quick = false, baseline } = {}) {
  const header = metadata(baseline)
  const workloads = scenarios(quick)
  const runs = []
  const codes = {
    ...(baseline ? { baseline: await bundle('better.mjs', baseline) } : {}),
    candidate: await bundle('better.mjs', root),
    interactjs: await bundle('interact.mjs', root),
    '@use-gesture/vanilla': await bundle('vanilla.mjs', root),
  }
  const pinchCodes = {
    ...(baseline ? { baseline: await bundle('pinch.mjs', baseline) } : {}),
    candidate: await bundle('pinch.mjs', root),
  }
  const browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  try {
    for (const slot of plan(quick, Boolean(baseline))) {
      const { scenario, implementation } = slot
      const workload = workloads[scenario]
      const adapters = workload.touch ? pinchCodes : codes
      const result = await replay(browser, adapters[implementation], workload)
      const run = { ...slot, ...result }
      runs.push({ ...run, maxError: maxError(run) })
    }
    const environment = {
      os: process.platform,
      arch: process.arch,
      node: process.version,
      chrome: browser.version(),
      headless: true,
      viewport,
      crossOriginIsolated: true,
    }
    return { ...header, quick, environment, workloads, runs, summary: summarize(runs) }
  } finally {
    await browser.close()
  }
}

if (import.meta.main) {
  const { values } = parseArgs({
    options: {
      quick: { type: 'boolean', default: false },
      baseline: { type: 'string' },
      output: { type: 'string' },
      verify: { type: 'string' },
    },
  })
  assert.ok(
    Boolean(values.output) !== Boolean(values.verify),
    'Choose either --output FILE or --verify FILE',
  )
  if (values.output) {
    const report = await measure(values)
    // Persist even failing trajectories and timing samples for inspection.
    writeFileSync(values.output, `${JSON.stringify(report)}\n`)
  }
  const report = JSON.parse(readFileSync(values.output ?? values.verify, 'utf8'))
  verify(report, values.baseline)
  console.table(report.summary)
}
