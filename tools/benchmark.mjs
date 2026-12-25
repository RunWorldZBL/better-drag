import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build } from 'vite'
import { createDragSession } from '../packages/core/src/index.ts'
import { sourceDigest } from './measurement.mjs'

const quick = process.argv.includes('--quick')
const cache = resolve('tests/performance/node_modules/.cache')
await mkdir(cache, { recursive: true })
if (!process.env.PLAYWRIGHT_BROWSERS_PATH && existsSync(resolve(cache, 'browsers'))) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = resolve(cache, 'browsers')
}
const { chromium, firefox, webkit } = await import('playwright-core')
const round = (n, precision = 3) => Number(n.toFixed(precision))
function distribution(samples) {
  assert.ok(samples.length && samples.every(Number.isFinite))
  const sorted = [...samples].sort((a, b) => a - b)
  const percentile = (p) => round(sorted[Math.ceil(p * sorted.length) - 1])
  return { median: percentile(0.5), p95: percentile(0.95), max: percentile(1) }
}

function simulate(hz) {
  // A one-second path with a turn. Compute position error on every sample, not just release.
  const input = Array.from({ length: hz + 1 }, (_, i) => ({
    x: 80 + (240 * i) / hz,
    y: 40 + 120 * Math.sin((2 * Math.PI * i) / hz),
    time: (i * 1000) / hz,
  }))
  const repeats = quick ? 8 : 400
  const rounds = quick ? 2 : 5
  const rates = []
  let maxErrorPx = 0
  for (let round = 0; round <= rounds; round++) {
    const start = performance.now()
    for (let i = 0; i < repeats; i++) {
      const session = createDragSession({ threshold: 0 })
      session.down(input[0])
      for (let j = 1; j <= hz; j++) {
        const point = input[j]
        session.move(point)
        const { x, y } = session.position
        maxErrorPx = Math.max(maxErrorPx, Math.hypot(x - (point.x - 80), y - (point.y - 40)))
      }
      session.up(input[hz])
      session.destroy()
    }
    const seconds = (performance.now() - start) / 1000
    if (round) rates.push(Math.round((repeats * hz) / seconds))
  }
  return {
    hz,
    samples: hz * repeats * rounds,
    maxErrorPx,
    movesPerSecond: distribution(rates).median,
    rounds: rates,
  }
}

const digest = await sourceDigest()
const output = await build({
  configFile: false,
  logLevel: 'error',
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    write: false,
    lib: { entry: 'tests/performance/app.tsx', name: 'PerformanceApp', formats: ['iife'] },
  },
})
const bundle = (Array.isArray(output) ? output[0] : output).output.find(
  (chunk) => chunk.type === 'chunk',
)
async function fixture(browser) {
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 900, height: 600 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(12000)
  await page.setContent(
    '<style>body{margin:0}#target{position:absolute;left:20px;top:20px;width:120px;height:100px;background:teal;touch-action:none}</style>',
  )
  await page.addScriptTag({ content: bundle.code })
  await page.waitForFunction(() => !!window.perf)
  return { page, errors }
}

async function mouseRun(page, scenario, steps, count = 1) {
  const start = await page.evaluate(
    ([scenario, count]) => window.perf.mount(scenario, count),
    [scenario, count],
  )
  await page.mouse.move(40, 40)
  await page.mouse.down()
  await page.mouse.move(280, 160, { steps })
  await page.mouse.up()
  const { left, top, samples, work, renders, updates } = await page.evaluate(() =>
    window.perf.result(),
  )
  const offset = scenario === 'blank' ? 0 : 1
  const error = Math.hypot(left - start.left - 240 * offset, top - start.top - 120 * offset)
  assert.ok(error < 0.01, `${scenario} position error: ${error}`)
  assert.ok(samples.length > 0)
  return {
    scenario,
    count,
    steps,
    trustedSamples: samples.length,
    mountMs: round(start.mountMs),
    timeToBubbleMs: distribution(samples),
    captureToBubbleMs: distribution(work),
    errorPx: error,
    additionalRenders: renders - start.renders,
    updates,
  }
}

async function compatibility(page) {
  const drag = await mouseRun(page, 'drag', 8)
  await page.evaluate(() => window.perf.mount('drag'))
  await page.mouse.move(40, 40)
  await page.mouse.down()
  await page.mouse.move(120, 80)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  const rect = () => page.locator('#target').boundingBox()
  assert.equal((await rect()).x, 20)
  await page.locator('#target').focus()
  await page.keyboard.press('ArrowRight')
  assert.equal((await rect()).x, 30)
  await page.evaluate(() => window.perf.setupTap())
  await page.touchscreen.tap(40, 40)
  assert.equal(await page.evaluate(() => window.perf.taps()), 1)
  await page.evaluate(() => window.perf.unmount())
  return {
    status: 'passed',
    mouseErrorPx: drag.errorPx,
    escapeRestore: true,
    keyboardStepPx: 10,
    emulatedTouchTap: true,
  }
}

async function frameRuns(page) {
  const results = []
  for (const scenario of ['blank', 'native', 'drag']) {
    const intervals = await page.evaluate(
      ([scenario, count]) => window.perf.frames(scenario, count),
      [scenario, quick ? 12 : 120],
    )
    const stats = distribution(intervals)
    const baseline = results[0]?.intervalMs.median ?? stats.median
    results.push({
      scenario,
      intervals: intervals.length,
      hz: round((intervals.length * 1000) / intervals.reduce((a, b) => a + b), 2),
      intervalMs: stats,
      lateIntervals: intervals.filter((ms) => ms > baseline * 1.5).length,
    })
  }
  await page.evaluate(() => window.perf.unmount())
  return results
}

async function syntheticBursts(page) {
  const results = []
  const samples = quick ? 250 : 10000
  for (const scenario of ['blank', 'native', 'drag']) {
    const { latency, offset } = await page.evaluate(
      ([scenario, n]) => window.perf.burst(scenario, n),
      [scenario, samples],
    )
    const expected = scenario === 'blank' ? 0 : samples % 300
    assert.equal(offset, expected)
    results.push({
      scenario,
      samples,
      dispatchMs: distribution(latency),
      meanMs: round(latency.reduce((sum, ms) => sum + ms, 0) / samples, 5),
    })
  }
  return results
}

async function memoryRun(browser) {
  const { page, errors } = await fixture(browser)
  const session = await page.context().newCDPSession(page)
  const samples = []
  const batches = quick ? 2 : 10
  const size = quick ? 30 : 1500
  // CDP counters include framework/page baselines, so sample after warmup and forced GC.
  async function read(cycles) {
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => resolve(true))))
    await session.send('HeapProfiler.collectGarbage')
    const { jsEventListeners, nodes } = await session.send('Memory.getDOMCounters')
    const { usedSize } = await session.send('Runtime.getHeapUsage')
    samples.push({ cycles, heapBytes: usedSize, listeners: jsEventListeners, nodes })
  }
  const churn = (n) => page.evaluate((n) => window.perf.churn(n), n)
  await churn(quick ? 10 : 500)
  await read(0)
  for (let i = 1; i <= batches; i++) {
    await churn(size)
    await read(i * size)
  }
  assert.deepEqual(errors, [])
  await page.close()
  const diff = (field) => samples.at(-1)[field] - samples[0][field]
  return {
    cycles: size * batches,
    samples,
    heapDeltaBytes: diff('heapBytes'),
    listenerDelta: diff('listeners'),
    nodeDelta: diff('nodes'),
  }
}

const report = {
  mode: quick ? 'quick' : 'full',
  recordedAt: new Date().toISOString(),
  sourceDigest: digest,
  environment: {
    os: process.platform,
    deviceClass: 'desktop',
    arch: process.arch,
    node: process.version,
    headless: true,
    viewport: [900, 600],
  },
  simulated: [60, 120].map(simulate),
  compatibility: [],
}
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
try {
  const { page, errors } = await fixture(browser)
  report.compatibility.push({
    engine: 'chromium',
    version: browser.version(),
    ...(await compatibility(page)),
  })
  const frames = await frameRuns(page)
  const bursts = await syntheticBursts(page)
  const mouse = []
  for (const scenario of ['blank', 'native', 'drag', 'many'])
    mouse.push(
      await mouseRun(
        page,
        scenario,
        quick ? 12 : 120,
        scenario === 'many' ? (quick ? 100 : 1000) : 1,
      ),
    )
  const react = await mouseRun(page, 'react', quick ? 12 : 120)
  await page.evaluate(() => window.perf.unmount())
  assert.deepEqual(errors, [])
  await page.close()
  const memory = await memoryRun(browser)
  report.chrome = { version: browser.version(), frames, bursts, mouse, react, memory }
} finally {
  await browser.close()
}

for (const engine of [firefox, webkit]) {
  const name = engine.name()
  if (!existsSync(engine.executablePath())) {
    report.compatibility.push({ engine: name, status: 'not installed' })
    continue
  }
  const home = await mkdtemp(resolve(cache, 'profile-'))
  let browser
  try {
    await mkdir(resolve(home, 'Downloads'))
    for (const directory of ['Application Support', 'Caches'])
      await mkdir(resolve(home, 'Library', directory, 'Firefox/Profiles'), { recursive: true })
    browser = await engine.launch({ env: { ...process.env, HOME: home, CFFIXED_USER_HOME: home } })
    const { page, errors } = await fixture(browser)
    report.compatibility.push({
      engine: name,
      version: browser.version(),
      ...(await compatibility(page)),
    })
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    await rm(home, { recursive: true, force: true })
  }
}

assert.equal(
  report.sourceDigest,
  await sourceDigest(),
  'Sources changed during the benchmark, rerun for a stable comparison',
)
const { frames, mouse, react, memory, bursts } = report.chrome
const dragFrames = frames.find((entry) => entry.scenario === 'drag')
report.budgets = {
  coreThroughput: report.simulated.every((run) => run.movesPerSecond >= 12000),
  position:
    report.simulated.every((run) => run.maxErrorPx < 1e-6) &&
    mouse.every((run) => run.errorPx < 0.01),
  mouseWork: [...mouse, react].every((run) => run.captureToBubbleMs.p95 <= 1),
  burstWork: bursts.every((run) => run.meanMs <= 0.5),
  framePacing: dragFrames.lateIntervals / dragFrames.intervals <= 0.02,
  heapGrowth: memory.heapDeltaBytes <= 1024 * 1024,
  listeners: memory.listenerDelta <= 0,
  nodes: memory.nodeDelta <= 0,
  react: react.additionalRenders === 0 && react.updates > 0,
}
const json = JSON.stringify(report, null, 2)
console.log(json)
if (!quick) {
  await mkdir('reports', { recursive: true })
  await writeFile('reports/performance.json', `${json}\n`)
}
