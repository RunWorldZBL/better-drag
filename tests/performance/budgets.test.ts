import assert from 'node:assert/strict'
import test from 'node:test'
import { checkPackageSize, checkSize, gzipLimits, sizeReport } from '../../tools/size-budget.ts'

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

test('the compressed npm tarball stays within 70,000 bytes', () => {
  assert.doesNotThrow(() => checkPackageSize(70_000))
  for (const bytes of [70_001, 139_041, 0, -1, 1.5, Number.NaN, Infinity]) {
    assert.throws(() => checkPackageSize(bytes), /tarball/)
  }
})

test('the size report compares the tarball and each independent gzip entry to dev.0', () => {
  const sizes = Object.fromEntries(Object.keys(gzipLimits).map((name) => [name, { gzip: 1 }]))
  const report = sizeReport({
    packageBytes: 57_080,
    sizes: { ...sizes, './react': { gzip: 8844 }, './vue': { gzip: 9220 }, '.': { gzip: 9049 } },
  })
  assert.equal(report.baseline, '1.1.0-dev.0')
  assert.deepEqual(report.tarball, { before: 139_041, after: 57_080, delta: -81_961 })
  assert.deepEqual(report.entries.map(({ entry }) => entry).sort(), Object.keys(gzipLimits).sort())
  assert.equal(report.entries.find(({ entry }) => entry === './react')?.delta, 1)
  assert.equal(report.entries.find(({ entry }) => entry === './vue')?.delta, -1)
  assert.equal(report.entries.find(({ entry }) => entry === '.')?.delta, 0)
})
