import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { build } from 'vite'

const args = process.argv.slice(2)
if (args.some((arg) => !['--quick', '--smoke'].includes(arg)))
  throw new Error('Usage: node tools/soak.mjs [--quick]')
const quick = args.length > 0
const intervalMs = quick ? 500 : 30000
const sampleEvery = quick ? 4 : 10
const targetMs = quick ? 6000 : 7200000
const cycles = targetMs / intervalMs
const warmup = 8

async function digest() {
  const hash = createHash('sha256')
  const files = ['tools/soak.mjs', 'tests/performance/soak.ts']
  for (const module of ['core', 'web', 'gestures']) {
    const dir = `packages/${module}/src`
    for (const file of await readdir(dir, { recursive: true }))
      if (file.endsWith('.ts')) files.push(`${dir}/${file}`)
  }
  for (const file of files.sort()) hash.update(file).update(await readFile(file))
  return hash.digest('hex')
}

const sourceDigest = await digest()
const built = await build({
  configFile: false,
  logLevel: 'error',
  build: {
    write: false,
    lib: { entry: 'tests/performance/soak.ts', name: 'Soak', formats: ['iife'] },
  },
})
const bundle = (Array.isArray(built) ? built[0] : built).output.find((o) => o.type === 'chunk').code
assert.equal(sourceDigest, await digest(), 'Sources changed during build')
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
const viewport = { width: 600, height: 400 }
const report = {
  mode: quick ? 'quick' : 'full',
  environment: {
    os: process.platform,
    arch: process.arch,
    node: process.version,
    chrome: browser.version(),
    headless: true,
    viewport,
  },
  sourceDigest,
  bundleDigest: createHash('sha256').update(bundle).digest('hex'),
  targetMs,
  intervalMs,
  sampleEvery,
  warmup,
  completed: false,
  errors: 0,
  cycles: 0,
  web: 0,
  gestures: 0,
  interrupted: 0,
  maxGapMs: 0,
  trustedDrags: { control: 0, library: 0 },
  samples: [],
}
const pages = []
async function fixture(name) {
  const page = await browser.newPage({ viewport })
  page.on('pageerror', () => report.errors++)
  page.on('crash', () => report.errors++)
  await page.route('**/*', (route) => route.abort())
  await page.setContent(
    '<style>body{margin:0}div{position:absolute;left:20px;width:110px;height:90px;background:teal;touch-action:none}</style><body></body>',
  )
  await page.addScriptTag({ content: bundle })
  const cdp = await page.context().newCDPSession(page)
  pages.push({ page, cdp, name })
}

// Compare two independent renderer targets. The control runs the same DOM and mouse
// sequence with the same harness and bundle, but never binds a library controller.
async function cycle(i, measured) {
  const web = i % 2 === 0
  const interrupt = i % 4 >= 2
  for (const { page, name } of pages) {
    await page.evaluate((web) => window.soak.begin(web), web)
    for (const y of [45, 185]) {
      await page.mouse.move(45, y)
      await page.mouse.down()
      await page.mouse.move(125, y, { steps: 3 })
      if (y === 45 || !interrupt) await page.mouse.up()
    }
    const result = await page.evaluate(() => window.soak.end())
    if (interrupt) await page.mouse.up()
    const library = name === 'library'
    assert.deepEqual(result, {
      durable: library ? 80 : 0,
      offset: library ? 80 : 0,
      completed: library && !interrupt,
      trusted: true,
    })
    if (measured) report.trustedDrags[name] += 2
  }
  if (measured) {
    report.cycles++
    if (web) report.web++
    else report.gestures++
    if (interrupt) report.interrupted++
  }
}

async function sample() {
  const row = { cycles: report.cycles }
  for (const { page, cdp, name } of pages) {
    await page.evaluate(
      () =>
        new Promise((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))),
        ),
    )
    const { usedSize: beforeGcBytes } = await cdp.send('Runtime.getHeapUsage')
    await cdp.send('HeapProfiler.collectGarbage')
    const {
      jsEventListeners: listeners,
      nodes,
      documents,
    } = await cdp.send('Memory.getDOMCounters')
    const { usedSize: heapBytes } = await cdp.send('Runtime.getHeapUsage')
    row[name] = { beforeGcBytes, heapBytes, listeners, nodes, documents }
  }
  return row
}

function summary(name) {
  const samples = report.samples.map((s) => s[name])
  const change = (key) => samples.at(-1)[key] - samples[0][key]
  const peak = (key) => Math.max(...samples.map((s) => s[key])) - samples[0][key]
  return {
    heapDeltaBytes: change('heapBytes'),
    peakHeapGrowthBytes: peak('heapBytes'),
    listenerDelta: change('listeners'),
    peakListenerGrowth: peak('listeners'),
    nodeDelta: change('nodes'),
    peakNodeGrowth: peak('nodes'),
    disposedListenerDelta: report.disposed[name].listeners - report.baseline[name].listeners,
    disposedNodeDelta: report.disposed[name].nodes - report.baseline[name].nodes,
    disposedHeapDeltaBytes: report.disposed[name].heapBytes - report.baseline[name].heapBytes,
  }
}

async function save(dir, file) {
  await mkdir(dir, { recursive: true })
  const dest = `${dir}/${file}`
  await writeFile(`${dest}.tmp`, `${JSON.stringify(report, null, 2)}\n`)
  await rename(`${dest}.tmp`, dest)
}

try {
  await fixture('control')
  await fixture('library')
  report.baseline = await sample()
  for (const { name, page } of pages)
    await page.evaluate((enabled) => window.soak.mount(enabled), name === 'library')
  for (let i = 0; i < warmup; i++) await cycle(i, false)
  const first = await sample()
  report.samples.push({ ...first, elapsedMs: 0 })
  report.startedAt = new Date().toISOString()
  const started = performance.now()
  const startWall = Date.now()
  let previous = startWall
  if (!quick) await save('.artifacts', 'soak.partial.json')
  for (let i = 1; i <= cycles; i++) {
    // Use absolute deadlines rather than accumulating input or GC overhead.
    const deadline = started + i * intervalMs
    while (performance.now() < deadline) await sleep(Math.ceil(deadline - performance.now()))
    const now = Date.now()
    report.maxGapMs = Math.max(report.maxGapMs, now - previous)
    previous = now
    await cycle(i - 1, true)
    if (i % sampleEvery === 0) {
      const point = await sample()
      report.samples.push({ ...point, elapsedMs: Math.floor(performance.now() - started) })
      if (!quick) {
        await save('.artifacts', 'soak.partial.json')
        console.error('Completed', i, 'of', cycles, 'cycles')
      }
    }
  }
  report.elapsedMs = Math.floor(performance.now() - started)
  report.wallMs = Date.now() - startWall
  report.finishedAt = new Date().toISOString()
  for (const { page } of pages) await page.evaluate(() => window.soak.unmount())
  report.disposed = await sample()
  report.sourcesStable = (await digest()) === sourceDigest
  report.summary = { control: summary('control'), library: summary('library') }
  const { library, control } = report.summary
  report.adjustedHeapDeltaBytes = library.heapDeltaBytes - control.heapDeltaBytes
  report.budgets = {
    continuous:
      report.elapsedMs >= targetMs &&
      report.maxGapMs <= 2 * intervalMs &&
      Math.abs(report.wallMs - report.elapsedMs) <= intervalMs,
    residentListeners: library.peakListenerGrowth <= 0,
    residentNodes: library.peakNodeGrowth <= 0,
    released: library.disposedListenerDelta <= 0 && library.disposedNodeDelta <= 0,
    heap: library.heapDeltaBytes <= 1024 * 1024,
    clean: report.errors === 0,
    reproducible: report.sourcesStable,
  }
  report.completed = true
  if (!quick) {
    await save('reports', 'soak.json')
    await rm('.artifacts/soak.partial.json', { force: true })
  }
  console.log(JSON.stringify(report, null, 2))
} finally {
  await browser.close()
}
