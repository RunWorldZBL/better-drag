import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { type Browser, chromium } from 'playwright-core'
import { build } from 'vite'
import { type ComparisonWindow, html, mount, type Snapshot } from './page.ts'
import {
  type ComparisonAttempt,
  type ComparisonReport,
  type Failure,
  maxError,
  metadata,
  plan,
  type Run,
  root,
  type Slot,
  scenarios,
  summarize,
  verify,
  verifyRun,
  viewport,
  type Workload,
} from './report.ts'

declare const window: ComparisonWindow

async function bundle(adapter: string, source: string) {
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
  const built = Array.isArray(result) ? result[0] : result
  assert.ok(built && 'output' in built)
  const chunk = built.output[0]
  assert.ok(chunk?.type === 'chunk')
  return chunk.code
}

// Do not put exception messages, stack traces or local paths in shareable evidence.
function failure(stage: string, error: unknown): Failure {
  const name =
    error instanceof Error &&
    ['TypeError', 'SyntaxError', 'RangeError', 'TimeoutError', 'AssertionError'].includes(
      error.name,
    )
      ? error.name
      : 'Error'
  return { stage, name }
}

async function replay(
  browser: Browser,
  code: string,
  { trace, cpuRate, cells, touch = false }: Workload,
) {
  const page = await browser.newPage({
    offline: true,
    hasTouch: touch,
    viewport,
    serviceWorkers: 'block',
  })
  const errors: Failure[] = []
  let result: Partial<Snapshot> & Pick<Snapshot, 'samples'> = { samples: [] }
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
      const send = (
        type: 'touchStart' | 'touchMove' | 'touchEnd',
        points: ReturnType<typeof contacts>,
      ) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points })
      const contacts = (x: number) => [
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

export async function measure({
  quick = false,
  baseline,
}: {
  quick?: boolean
  baseline?: string
} = {}) {
  const workloads = scenarios(quick)
  const runs: Run[] = []
  const report: ComparisonAttempt = { quick, workloads, runs, status: 'passed' }
  let stage = 'dependencies'
  let browser: Browser | undefined
  let slot: Slot | undefined
  try {
    Object.assign(report, metadata(baseline))
    stage = 'build'
    type Adapters = Partial<Record<Slot['implementation'], string>>
    const codes: Adapters = {
      ...(baseline ? { baseline: await bundle('better.ts', baseline) } : {}),
      candidate: await bundle('better.ts', root),
      interactjs: await bundle('interact.ts', root),
      '@use-gesture/vanilla': await bundle('vanilla.ts', root),
    }
    const pinchCodes: Adapters = {
      ...(baseline ? { baseline: await bundle('pinch.ts', baseline) } : {}),
      candidate: await bundle('pinch.ts', root),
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
      const code = adapters[implementation]
      assert.ok(code)
      const result = await replay(browser, code, workload)
      const run = { ...slot, ...result, maxError: 0 }
      runs.push(run)
      stage = 'behavior'
      run.maxError = maxError(run)
      if (run.errors[0]) {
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

function persist(output: string, report: ComparisonAttempt, baseline?: string) {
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
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'EEXIST') throw error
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
    const file = values.output ?? values.verify
    assert.ok(file)
    const report: ComparisonReport = JSON.parse(readFileSync(file, 'utf8'))
    verify(report, values.baseline)
    console.table(report.summary)
  }
}
