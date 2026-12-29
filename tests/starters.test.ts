import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

for (const starter of ['typescript', 'react', 'angular', 'svelte', 'solid']) {
  test(`${starter} starter uses the published package without workspace aliases`, () => {
    const root = new URL(`../examples/starters/${starter}/`, import.meta.url)
    const read = (name: string) => readFileSync(new URL(name, root), 'utf8')
    const manifest = JSON.parse(read('package.json'))
    assert.equal(manifest.private, true)
    const version = manifest.dependencies['better-drag']
    assert.match(version, /^\d+\.\d+\.\d+$/)
    const lock = JSON.parse(read('package-lock.json'))
    assert.equal(lock.packages[''].dependencies['better-drag'], version)
    const installed = lock.packages['node_modules/better-drag']
    assert.equal(installed.version, version)
    assert.equal(
      installed.resolved,
      `https://registry.npmjs.org/better-drag/-/better-drag-${version}.tgz`,
    )
    assert.match(installed.integrity, /^sha512-/)
    assert.equal(JSON.parse(read('tsconfig.json')).compilerOptions.strict, true)
    assert.doesNotMatch(read('package-lock.json'), /(?:file:|workspace:|link:|git\+|\/Users\/)/)
  })
}
