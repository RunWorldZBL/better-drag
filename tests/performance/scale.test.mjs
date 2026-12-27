import assert from 'node:assert/strict'
import test from 'node:test'
import { checkLive } from '../../tools/performance/budgets.mjs'
import { summarize } from '../../tools/performance/scale.mjs'

test('scale percentiles pool the move samples, retaining slow tails and timer zeros', () => {
  const rounds = [
    { work: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9] },
    { work: [0, 1, 2, 3, 4, 5, 6, 7, 8, 100] },
  ]
  assert.deepEqual(summarize(rounds), { samples: 20, p50: 4, p95: 9, p99: 100 })
  for (const work of [[], [1, -1], [Infinity], [NaN]]) assert.throws(() => summarize([{ work }]))
})

test('a correct last gap cannot hide a missed move, wrong target or earlier bad insertion', async () => {
  const { validateTrial } = await import('../../tools/performance/scale.mjs')
  const trace = {
    work: [1, 1, 1, 1],
    positions: [11, 17, 11, 5],
    drop: 5,
    target: 1,
    stale: 0,
    startMs: 0,
    mountMs: 1,
    releaseMs: 0.5,
    releasedOnce: true,
    destroyMs: 1,
  }
  const cross = { kind: 'cross', count: 1000 }
  validateTrial(cross, 4, trace)
  for (const patch of [
    { positions: [11, 11, 11, 5] },
    { work: [1, 1, 1] },
    { drop: 4 },
    { target: 0 },
    { stale: 1 },
    { releaseMs: null },
    { releaseMs: -1 },
  ])
    assert.throws(() => validateTrial(cross, 4, { ...trace, ...patch }))
})

test('quick scale smoke measures real browser input for all public paths', async () => {
  const { benchmark } = await import('../../tools/performance/scale-run.mjs')
  const report = await benchmark({ quick: true })
  assert.equal(report.mode, 'quick')
  assert.equal(report.scenarios.length, 15)
  checkLive(report.scenarios)
  for (const { before, after } of report.scenarios) {
    assert.equal(before, undefined)
    assert.equal(after.samples, 12)
    assert.equal(after.rounds.length, 1)
    assert.equal(after.rounds[0].positions.length, 12)
    assert.ok(Number.isFinite(after.rounds[0].releaseMs))
    assert.ok(after.p99 >= after.p95)
  }
})

// Give the same browser workload deliberately broken public bindings. The checker
// must notice faults even if the correct final position is eventually reported.
async function listTrial(t, adapter, steps) {
  const { chromium } = await import('playwright-core')
  const { trial } = await import('../../tools/performance/scale-run.mjs')
  const { bundle } = await import('../../tools/performance/runtime.mjs')
  const browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  t.after(() => browser.close())
  const script = await bundle('.', 'dnd')
  return trial(browser, { kind: 'list', count: 100 }, script + adapter, steps)
}

test('a warmup callback cannot stand in for the first recorded move', async (t) => {
  await assert.rejects(
    listTrial(
      t,
      `
    const sortable = window.library.sortable
    window.library = {sortable(el,opts) {
      let moves = 0
      return sortable(el,{...opts,onMove(drag,drop) {
        if (++moves !== 9) opts.onMove(drag,drop)
      }})
    }}`,
      96,
    ),
    /wrong offset|unexpected callback/,
  )
})

test('rejects a leftover placeholder at release even if destroy eventually removes it', async (t) => {
  await assert.rejects(
    listTrial(
      t,
      `
    const sortable = window.library.sortable
    window.library = {sortable(el,opts) {
      const marker=document.createElement('div')
      marker.setAttribute('data-bd-placeholder','')
      const handle=sortable(el,{...opts,onDrop(drop) {
        document.body.append(marker)
        opts.onDrop(drop)
      }})
      return {destroy(){ marker.remove();handle.destroy() }}
    }}`,
      12,
    ),
    /leftover overlay/,
  )
})

test('a callback with the right position only counts during the real release', async (t) => {
  const { chromium } = await import('playwright-core')
  const { trial } = await import('../../tools/performance/scale-run.mjs')
  const { bundle } = await import('../../tools/performance/runtime.mjs')
  const browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  t.after(() => browser.close())
  const source = await bundle('.', 'gestures')
  const early = `;{
 const bind=window.library.gestures
 window.library.gestures=(el,opts)=> {
   let moves=0
   return bind(el,{...opts,onGesture(e){
     if(e.phase==='end')return
     opts.onGesture(e)
     if(++moves===20)opts.onGesture({...e,phase:'end'})
   }})
 }
 }`
  await assert.rejects(trial(browser, { kind: 'pan', count: 1 }, source + early, 12), /release/)
})
