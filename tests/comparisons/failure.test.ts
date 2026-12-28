import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { type TestContext, test } from 'node:test'
import { type ComparisonAttempt, root, verify, verifyInstallation } from './report.ts'

// Exercise the CLI against a deliberately broken baseline using the public bindings.
function fixture(t: TestContext, drag: string) {
  const baseline = mkdtempSync(resolve(tmpdir(), 'comparison-'))
  t.after(() => rmSync(baseline, { recursive: true, force: true }))
  copyFileSync(resolve(root, 'publish.json'), resolve(baseline, 'publish.json'))
  for (const name of ['web', 'gestures']) {
    const entry = `packages/${name}/src`
    mkdirSync(resolve(baseline, entry), { recursive: true })
    const source = JSON.stringify(resolve(root, entry, 'index.ts'))
    writeFileSync(
      resolve(baseline, entry, 'index.ts'),
      name === 'web'
        ? `import {drag as bind} from ${source}\nexport function drag(element, options) {${drag}}`
        : `export {gestures} from ${source}`,
    )
  }
  const output = resolve(baseline, 'result.json')
  return {
    baseline,
    output,
    run: () =>
      spawnSync(
        process.execPath,
        ['tests/comparisons/run.ts', '--quick', '--baseline', baseline, '--output', output],
        { cwd: root, encoding: 'utf8' },
      ),
  }
}

test('one release at activation instead of pointerup fails despite a correct trajectory', (t) => {
  const { run, output } = fixture(
    t,
    `return bind(element,{...options,onDragStart:options.onRelease,onRelease:()=>{}})`,
  )
  const result = run()
  assert.equal(result.status, 1)
  const report: ComparisonAttempt = JSON.parse(readFileSync(output, 'utf8'))
  const early = report.runs.find(
    (run) => run.scenario === 'continuous' && run.implementation === 'baseline',
  )
  assert.equal(report.status, 'failed')
  assert.equal(report.failure?.stage, 'behavior')
  assert.ok(early?.releaseEvents?.[0])
  assert.deepEqual(early.endpoint, [240, 120])
  assert.equal(early.releases, 1)
  assert.equal(early.releaseEvents[0].type, 'pointermove')
  assert.ok(early.releaseEvents[0].moves < 12)
  assert.throws(() => verify(report))
})

test('destroy failure preserves previous and current samples away from the requested output', (t) => {
  const { run, output, baseline } = fixture(
    t,
    `
    const control=bind(element,options)
    return {destroy(){control.destroy();throw new TypeError('/private/sample-sensitive-path')}}
  `,
  )
  writeFileSync(output, 'previous report')
  const result = run()
  assert.equal(result.status, 1)
  assert.equal(readFileSync(output, 'utf8'), 'previous report')
  const failure = readdirSync(baseline).find((file) => file.startsWith('result.json.failed-'))
  assert.ok(failure)
  const text = readFileSync(resolve(baseline, failure), 'utf8')
  assert.ok(
    !text.includes('sample-sensitive-path') && !text.includes(baseline) && !text.includes(root),
  )
  const report: ComparisonAttempt = JSON.parse(text)
  assert.equal(report.status, 'failed')
  assert.equal(report.failure?.stage, 'cleanup')
  assert.equal(report.runs[0]?.samples.length, 12)
  const broken = report.runs.find(
    (run) => run.scenario === 'continuous' && run.implementation === 'baseline',
  )
  assert.ok(broken)
  assert.deepEqual(broken.endpoint, [240, 120])
  assert.equal(broken.samples.length, 12)
  assert.equal(broken.errors[0]?.stage, 'cleanup')
  assert.throws(() => verify(report))
})

test('a transitive version or license mismatch invalidates the installed comparison set', (t) => {
  const directory = mkdtempSync(resolve(tmpdir(), 'comparison-packages-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const { packages } = JSON.parse(
    readFileSync(resolve(import.meta.dirname, 'package-lock.json'), 'utf8'),
  )
  for (const dir of Object.keys(packages).filter(Boolean)) {
    mkdirSync(resolve(directory, dir), { recursive: true })
    copyFileSync(
      resolve(import.meta.dirname, dir, 'package.json'),
      resolve(directory, dir, 'package.json'),
    )
  }
  verifyInstallation(directory)
  for (const [name, field] of [
    ['@use-gesture/core', 'version'],
    ['@interactjs/types', 'license'],
  ] as const) {
    const file = resolve(directory, 'node_modules', name, 'package.json')
    const original = readFileSync(file, 'utf8')
    writeFileSync(file, JSON.stringify({ ...JSON.parse(original), [field]: 'mismatched' }))
    assert.throws(() => verifyInstallation(directory), new RegExp(name))
    writeFileSync(file, original)
  }
})
