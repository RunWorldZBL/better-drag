import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { setTimeout as sleep } from 'node:timers/promises'
import { chromium } from 'playwright-core'
import { build } from 'vite'
import type {
  Counters,
  Snapshot,
  SoakProgress,
  SoakReport,
  Surface,
} from './performance/soak-evidence.ts'

// Installed by tests/performance/soak.ts in each isolated renderer.
declare const window: Window & {
  soak: {
    mount(enabled: boolean): void
    begin(web: boolean): void
    end(): { durable: number; offset: number; completed: boolean; trusted: boolean }
    unmount(): void
  }
}

const args = process.argv.slice(2)
if (args.some((arg) => !['--quick', '--smoke'].includes(arg)))
  throw new Error('Usage: node tools/soak.ts [--quick]')
const quick = args.length > 0
const intervalMs = quick ? 500 : 30000
const sampleEvery = quick ? 4 : 10
const targetMs = quick ? 6000 : 7200000
const cycles = targetMs / intervalMs
const warmup = 8

async function digest() {
  const hash = createHash('sha256')
  const files = ['tools/soak.ts', 'tests/performance/soak.ts']
  for (const module of ['core', 'web', 'gestures']) {
    const dir = `packages/${module}/src`
    for (const file of await readdir(dir, { recursive: true }))
      if (file.endsWith('.ts')) files.push(`${dir}/${file.replaceAll('\\', '/')}`)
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
const output = Array.isArray(built) ? built[0] : built
assert.ok(output && 'output' in output, 'Expected a Vite build output')
const chunk = output.output.find((o) => o.type === 'chunk')
assert.ok(chunk, 'Expected a soak fixture script')
const bundle = chunk.code
assert.equal(sourceDigest, await digest(), 'Sources changed during build')
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
const viewport = { width: 600, height: 400 }
const report: SoakProgress = {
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
const surfaces = ['control', 'library'] as const
type Fixture = Awaited<ReturnType<typeof fixture>>
let pages: Record<Surface, Fixture>
async function fixture() {
  const page = await browser.newPage({ viewport })
  page.on('pageerror', () => report.errors++)
  page.on('crash', () => report.errors++)
  await page.route('**/*', (route) => route.abort())
  await page.setContent(
    '<style>body{margin:0}div{position:absolute;left:20px;width:110px;height:90px;background:teal;touch-action:none}</style><body></body>',
  )
  await page.addScriptTag({ content: bundle })
  const cdp = await page.context().newCDPSession(page)
  return { page, cdp }
}

// Compare two independent renderer targets. The control runs the same DOM and mouse
// sequence with the same harness and bundle, but never binds a library controller.
async function cycle(i: number, measured: boolean) {
  const web = i % 2 === 0
  const interrupt = i % 4 >= 2
  for (const name of surfaces) {
    const { page } = pages[name]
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

async function counters({ page, cdp }: Fixture): Promise<Counters> {
  await page.evaluate(
    () =>
      new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))),
      ),
  )
  const { usedSize: beforeGcBytes } = await cdp.send('Runtime.getHeapUsage')
  await cdp.send('HeapProfiler.collectGarbage')
  const { jsEventListeners: listeners, nodes, documents } = await cdp.send('Memory.getDOMCounters')
  const { usedSize: heapBytes } = await cdp.send('Runtime.getHeapUsage')
  return { beforeGcBytes, heapBytes, listeners, nodes, documents }
}

async function sample(): Promise<Snapshot> {
  return {
    cycles: report.cycles,
    control: await counters(pages.control),
    library: await counters(pages.library),
  }
}

function summary(name: Surface, baseline: Snapshot, disposed: Snapshot) {
  const samples = report.samples.map((s) => s[name])
  const first = samples[0]
  const last = samples.at(-1)
  assert.ok(first && last)
  const change = (key: keyof Counters) => last[key] - first[key]
  const peak = (key: keyof Counters) => Math.max(...samples.map((s) => s[key])) - first[key]
  return {
    heapDeltaBytes: change('heapBytes'),
    peakHeapGrowthBytes: peak('heapBytes'),
    listenerDelta: change('listeners'),
    peakListenerGrowth: peak('listeners'),
    nodeDelta: change('nodes'),
    peakNodeGrowth: peak('nodes'),
    disposedListenerDelta: disposed[name].listeners - baseline[name].listeners,
    disposedNodeDelta: disposed[name].nodes - baseline[name].nodes,
    disposedHeapDeltaBytes: disposed[name].heapBytes - baseline[name].heapBytes,
  }
}

async function save(
  dir: string,
  file: string,
  data: SoakProgress & Pick<SoakReport, 'baseline' | 'startedAt'>,
) {
  await mkdir(dir, { recursive: true })
  const dest = `${dir}/${file}`
  await writeFile(`${dest}.tmp`, `${JSON.stringify(data, null, 2)}\n`)
  await rename(`${dest}.tmp`, dest)
}

try {
  pages = { control: await fixture(), library: await fixture() }
  const baseline = await sample()
  for (const name of surfaces)
    await pages[name].page.evaluate((enabled) => window.soak.mount(enabled), name === 'library')
  for (let i = 0; i < warmup; i++) await cycle(i, false)
  const first = await sample()
  report.samples.push({ ...first, elapsedMs: 0 })
  const startedAt = new Date().toISOString()
  const savePartial = () =>
    save('.artifacts', 'soak.partial.json', { ...report, baseline, startedAt })
  const started = performance.now()
  const startWall = Date.now()
  let previous = startWall
  if (!quick) await savePartial()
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
        await savePartial()
        console.error('Completed', i, 'of', cycles, 'cycles')
      }
    }
  }
  const elapsedMs = Math.floor(performance.now() - started)
  const wallMs = Date.now() - startWall
  const finishedAt = new Date().toISOString()
  for (const name of surfaces) await pages[name].page.evaluate(() => window.soak.unmount())
  const disposed = await sample()
  const sourcesStable = (await digest()) === sourceDigest
  const control = summary('control', baseline, disposed)
  const library = summary('library', baseline, disposed)
  const completed: SoakReport = {
    ...report,
    completed: true,
    baseline,
    startedAt,
    elapsedMs,
    wallMs,
    finishedAt,
    disposed,
    sourcesStable,
    summary: { control, library },
    adjustedHeapDeltaBytes: library.heapDeltaBytes - control.heapDeltaBytes,
    budgets: {
      continuous:
        elapsedMs >= targetMs &&
        report.maxGapMs <= 2 * intervalMs &&
        Math.abs(wallMs - elapsedMs) <= intervalMs,
      residentListeners: library.peakListenerGrowth <= 0,
      residentNodes: library.peakNodeGrowth <= 0,
      released: library.disposedListenerDelta <= 0 && library.disposedNodeDelta <= 0,
      heap: library.heapDeltaBytes <= 1024 * 1024,
      clean: report.errors === 0,
      reproducible: sourcesStable,
    },
  }
  if (!quick) {
    await save('reports', 'soak.json', completed)
    await rm('.artifacts/soak.partial.json', { force: true })
  }
  console.log(JSON.stringify(completed, null, 2))
} finally {
  await browser.close()
}
