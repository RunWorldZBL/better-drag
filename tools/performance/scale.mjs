import assert from 'node:assert/strict'

/** Pooled nearest ranks, in milliseconds. Keep samples below timer resolution as zero. */
export function summarize(rounds) {
  const sorted = rounds.flatMap(({ work }) => work).sort((a, b) => a - b)
  assert.ok(sorted.length && sorted.every((n) => Number.isFinite(n) && n >= 0))
  const rank = (p) => sorted[Math.ceil((sorted.length * p) / 100) - 1]
  return { samples: sorted.length, p50: rank(50), p95: rank(95), p99: rank(99) }
}

// Activate before sampling. Measured travel goes from y=183 to y=663 and back,
// avoiding midpoints even at the ends. Every cell is 80x40 in a four-column grid.
export const path = { x: 137, down: 23, start: 183, turn: 663, column: 360 }
export const cases = [
  ...['drag', 'pan'].flatMap((kind) => [1, 100, 1000, 10000].map((count) => ({ kind, count }))),
  ...[100, 1000, 10000].map((count) => ({ kind: 'list', count })),
  { kind: 'grid', count: 1000 },
  { kind: 'cross', count: 1000 },
  { kind: 'virtual', count: 1000 },
  { kind: 'virtual', count: 10000 },
]
const time = (n) => Number.isFinite(n) && n >= 0
export function validateTrial({ kind }, steps, trial) {
  assert.equal(trial.releasedOnce, true, 'expected a single release during pointerup')
  assert.equal(trial.work.length, steps, 'one timed event per requested move')
  assert.ok(trial.work.every(time))
  assert.ok([trial.startMs, trial.mountMs, trial.releaseMs, trial.destroyMs].every(time))
  const expected = Array.from({ length: steps }, (_, index) => {
    const distance = (Math.min(index + 1, steps - index - 1) * 960) / steps
    const y = 183 + distance
    if (kind === 'drag' || kind === 'pan') return y - 23
    if (kind === 'grid') return Math.floor(y / 40) * 4 + 2
    return Math.round(y / 40)
  })
  assert.deepEqual(trial.positions, expected, 'wrong offset or insertion gap')
  assert.equal(trial.drop, expected.at(-1), 'wrong final position')
  assert.equal(trial.target, kind === 'cross' ? 1 : 0, 'wrong destination')
  assert.equal(trial.stale, 0, 'unexpected callback or leftover overlay')
}
