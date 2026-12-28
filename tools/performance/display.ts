import assert from 'node:assert/strict'
import type { bounds, PanelRun, PanelTask } from '../../tests/performance/panel-page.ts'
import { summarize } from './scale.ts'

export type ScreenSample = {
  modeHz: number
  width: number
  height: number
  pixelsWide: number
  pixelsHigh: number
  intervalsMs: number[]
}

/** Measure delivered callback cadence independently of the screen's reported mode. */
export function cadence(intervals: number[], hz: number) {
  assert.ok(intervals.length > 0 && intervals.every((n) => Number.isFinite(n) && n > 0))
  assert.ok(Number.isFinite(hz) && hz > 0)
  const observed = (1000 * intervals.length) / intervals.reduce((a, b) => a + b)
  const late = intervals.filter((n) => n > 1500 / hz).length
  return { hz: Number(observed.toFixed(2)), late, matched: Math.abs(observed / hz - 1) <= 0.05 }
}

export function validateScreen(hz: number, native: ScreenSample, win: ReturnType<typeof bounds>) {
  assert.equal(native.modeHz, hz, 'macOS switched modes')
  assert.equal(native.intervalsMs.length, 180)
  assert.ok(
    cadence(native.intervalsMs, hz).matched,
    'native display-link cadence differs by more than 5%',
  )
  assert.equal(win.screenWidth, native.width)
  assert.equal(win.screenHeight, native.height)
  assert.ok(
    win.visible &&
      win.focused &&
      win.width > 0 &&
      win.height > 0 &&
      win.x >= 0 &&
      win.y >= 0 &&
      win.x + win.width <= native.width &&
      win.y + win.height <= native.height,
    'keep the test window visible on the primary display',
  )
}

export function analyzePanel(task: PanelTask, hz: number, runs: PanelRun[]) {
  assert.equal(runs.length, 2)
  for (const r of runs) {
    assert.equal(r.intervalsMs.length, 120)
    assert.equal(r.steps, 60)
    assert.equal(r.work.length, r.steps)
    assert.equal(r.age.length, r.steps)
    assert.equal(r.cancelled, 0)
    assert.deepEqual(r.releases, task === 'blank' ? [] : task === 'list' ? [3, 7] : [100, 240])
    assert.equal(r.frameError, 0)
    assert.equal(r.mouseError, 0)
    assert.equal(r.endpoint, task === 'blank' ? 0 : task === 'list' ? 7 : 240)
  }
  const pool = (key: 'work' | 'intervalsMs' | 'age') => runs.map((r) => ({ work: r[key] }))
  return {
    frames: {
      ...cadence(
        runs.flatMap((r) => r.intervalsMs),
        hz,
      ),
      ...summarize(pool('intervalsMs')),
    },
    processing: summarize(pool('work')),
    age: summarize(pool('age')),
  }
}
