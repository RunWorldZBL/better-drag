import assert from 'node:assert/strict'
import test from 'node:test'
import { cadence } from '../../tools/performance/display.ts'

test('a selected refresh rate alone cannot establish high-refresh rendering', () => {
  const locked = Array<number>(180).fill(16.667)
  const result = cadence(locked, 120)
  assert.equal(result.hz, 60)
  assert.equal(result.late, 180)
  assert.equal(result.matched, false)
  const real = Array<number>(180).fill(8.333)
  real[47] = 16.667
  const measured = cadence(real, 120)
  assert.equal(measured.late, 1)
  assert.equal(measured.matched, true)
  for (const invalid of [[], [0], [-1], [NaN], [Infinity]])
    assert.throws(() => cadence(invalid, 120))
})

test('screen probe requires the full window on the primary display throughout the run', async () => {
  const { validateScreen } = await import('../../tools/performance/display.ts')
  const native = {
    modeHz: 120,
    width: 2560,
    height: 1440,
    pixelsWide: 2560,
    pixelsHigh: 1440,
    intervalsMs: Array<number>(180).fill(8.333),
  }
  const window = {
    x: 72,
    y: 120,
    width: 990,
    height: 800,
    screenWidth: 2560,
    screenHeight: 1440,
    visible: true,
    focused: true,
  }
  validateScreen(120, native, window)
  for (const changes of [
    { focused: false },
    { visible: false },
    { x: -10 },
    { screenWidth: 1280 },
    { y: 780 },
  ])
    assert.throws(() => validateScreen(120, native, { ...window, ...changes }))
  assert.throws(() => validateScreen(60, native, window))
  assert.throws(() =>
    validateScreen(120, { ...native, intervalsMs: Array<number>(180).fill(16.667) }, window),
  )
})

test('panel evidence distinguishes actual callbacks from the separate automated mouse pass', async () => {
  const { analyzePanel } = await import('../../tools/performance/display.ts')
  const trace = {
    intervalsMs: Array<number>(120).fill(8.333),
    steps: 60,
    work: Array<number>(60).fill(0.1),
    age: Array<number>(60).fill(8),
    endpoint: 240,
    releases: [100, 240],
    cancelled: 0,
    frameError: 0,
    mouseError: 0,
  }
  const result = analyzePanel('drag', 120, [trace, trace])
  assert.equal(result.frames.hz, 120)
  assert.equal(result.frames.samples, 240)
  assert.equal(result.processing.samples, 120)
  assert.equal(result.age.p95, 8)
  for (const patch of [
    { releases: [] },
    { releases: [100, 240, 240] },
    { cancelled: 1 },
    { mouseError: 4 },
    { endpoint: 241 },
    { steps: 59 },
    { frameError: 0.2 },
    { age: [-1] },
  ])
    assert.throws(() => analyzePanel('drag', 120, [trace, { ...trace, ...patch }]))
})

test('a headless dry run checks every panel workload without qualifying a physical display', async () => {
  const { dryRun } = await import('../../tools/performance/panel-run.ts')
  const rows = await dryRun()
  assert.deepEqual(
    rows.map((r) => r.task),
    ['blank', 'native', 'drag', 'pan', 'list'],
  )
  for (const row of rows) {
    assert.equal(row.run.frameError, 0)
    assert.equal(row.run.mouseError, 0)
    assert.equal(row.run.steps, 60)
    assert.equal(row.run.endpoint, row.task === 'blank' ? 0 : row.task === 'list' ? 7 : 240)
    assert.equal(row.run.intervalsMs.length, 12)
  }
})
