import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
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
  verifyRun,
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

// Do not put exception messages, stack traces or local paths in shareable evidence.
function failure(stage, error) {
  const name = [
    'TypeError',
    'SyntaxError',
    'RangeError',
    'TimeoutError',
    'AssertionError',
  ].includes(error?.name)
    ? error.name
    : 'Error'
  return { stage, name }
}

async function replay(browser, code, { trace, cpuRate, cells, touch = false }) {
  const page = await browser.newPage({
    offline: true,
    hasTouch: touch,
    viewport,
    serviceWorkers: 'block',
  })
  const errors = []
  let result = { samples: [] }
  let stage = 'setup'
  let mounted = false
  try {
    page.on('pageerror', (error) => errors.push(failure(stage, error)))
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
    stage = 'mount'
    await page.addScriptTag({ content: code })
    await page.evaluate(mount, { cells, touch })
    mounted = true
    stage = 'input'
    if (touch) {
      const send = (type, points) =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points })
      const contacts = (x) => [
        { id: 1, x: 40, y: 40 },
        { id: 2, x, y: 40 },
      ]
      await send('touchStart', contacts(100))
      for (const [x] of trace) await send('touchMove', contacts(x))
      stage = 'release'
      await send('touchEnd', [])
    } else {
      await page.mouse.move(40, 40)
      await page.mouse.down()
      for (const [x, y] of trace) await page.mouse.move(x, y)
      stage = 'release'
      await page.mouse.up()
    }
  } catch (error) {
    errors.push(failure(stage, error))
  }
  // Capture the trajectory before calling third-party cleanup, even after input errors.
  if (mounted) {
    stage = 'snapshot'
    try {
      result = await page.evaluate(() => window.result())
    } catch (error) {
      errors.push(failure(stage, error))
    }
    stage = 'cleanup'
    try {
      await page.evaluate(() => window.dispose())
    } catch (error) {
      errors.push(failure(stage, error))
    }
  }
  stage = 'page-close'
  try {
    await page.close()
  } catch (error) {
    errors.push(failure(stage, error))
  }
  return { cpuRate, errors, ...result }
}

export async function measure({ quick = false, baseline } = {}) {
  const workloads = scenarios(quick)
  const runs = []
  const report = { quick, workloads, runs, status: 'passed' }
  let stage = 'dependencies'
  let browser
  let slot
  try {
    Object.assign(report, metadata(baseline))
    stage = 'build'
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
    stage = 'launch'
    browser = await chromium.launch(
      process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
    )
    report.environment = {
      os: process.platform,
      arch: process.arch,
      node: process.version,
      chrome: browser.version(),
      headless: true,
      viewport,
      crossOriginIsolated: true,
    }

    for (slot of plan(quick, Boolean(baseline))) {
      stage = 'page-open'
      const { scenario, implementation } = slot
      const workload = workloads[scenario]
      const adapters = workload.touch ? pinchCodes : codes
      const result = await replay(browser, adapters[implementation], workload)
      const run = { ...slot, ...result }
      runs.push(run)
      stage = 'behavior'
      run.maxError = maxError(run)
      if (run.errors.length) {
        report.failure = { ...slot, ...run.errors[0] }
        break
      }
      verifyRun(run, workloads)
    }
  } catch (error) {
    report.failure = { ...slot, ...failure(stage, error) }
  } finally {
    try {
      await browser?.close()
    } catch (error) {
      report.failure ??= failure('browser-close', error)
    }
  }
  report.summary = summarize(runs)
  if (report.failure) report.status = 'failed'
  return report
}

function persist(output, report, baseline) {
  // Validate the JSON representation before replacing a previously accepted result.
  if (!report.failure) {
    try {
      verify(JSON.parse(JSON.stringify(report)), baseline)
    } catch (error) {
      report.status = 'failed'
      report.failure = failure('validation', error)
    }
  }
  const body = `${JSON.stringify(report)}\n`
  if (report.failure) {
    let suffix = ''
    try {
      writeFileSync(output, body, { flag: 'wx' })
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      suffix = `.failed-${randomUUID()}.json`
      writeFileSync(output + suffix, body, { flag: 'wx' })
    }
    console.error('Comparison failed', report.failure, `Report saved to --output${suffix}`)
    process.exitCode = 1
    return
  }
  const temp = `${output}.tmp-${randomUUID()}`
  writeFileSync(temp, body, { flag: 'wx' })
  renameSync(temp, output)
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
    persist(values.output, report, values.baseline)
  }
  if (!process.exitCode) {
    const report = JSON.parse(readFileSync(values.output ?? values.verify, 'utf8'))
    verify(report, values.baseline)
    console.table(report.summary)
  }
}
