import assert from 'node:assert/strict'
import test from 'node:test'
import { checkSize, gzipLimits } from '../../tools/size-budget.mjs'

test('every bundled entry has an explicit gzip budget checked before packaging', () => {
  const measured = Object.fromEntries(
    Object.entries(gzipLimits).map(([name, gzip]) => [name, { gzip }]),
  )
  assert.doesNotThrow(() => checkSize(measured))
  assert.throws(
    () => checkSize({ ...measured, './web': { gzip: gzipLimits['./web'] + 1 } }),
    /web.*gzip/,
  )
  assert.throws(() => checkSize({ ...measured, './else': { gzip: 1 } }), /else/)
  const { '.': _default, ...incomplete } = measured
  assert.throws(() => checkSize(incomplete), /Missing/)
})
