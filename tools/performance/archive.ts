import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { fingerprint } from './runtime.ts'

// dev.4 supplied the measurements promoted to 1.0.0. Read its runner bytes
// without executing them. SDK, fixture and lockfile inputs still come from disk.
export const measuredRevision = '26f545c4ae2a96da646c486cb78a448e5ad3a916'

export function archivedInput(path: string) {
  return path.endsWith('.mjs')
    ? execFileSync('git', ['show', `${measuredRevision}:${path}`])
    : readFileSync(path)
}

// Use the exact adapter set of the measured release, independent of later additions.
export function archivedComparisonDigest() {
  const files = execFileSync(
    'git',
    ['ls-tree', '-r', '--name-only', measuredRevision, 'tests/comparisons'],
    { encoding: 'utf8' },
  )
    .split('\n')
    .filter((path) => path.endsWith('.mjs') && !path.endsWith('.test.mjs'))
  files.push('pnpm-lock.yaml', 'tests/comparisons/package-lock.json')
  const hash = createHash('sha256')
  for (const path of files.sort())
    hash.update(path).update('\0').update(archivedInput(path)).update('\0')
  return hash.digest('hex')
}

export async function verifyWorkload(actual: string, files: readonly string[]) {
  if (actual === (await fingerprint(files))) return
  const hash = createHash('sha256')
  for (const name of files.map((file) => file.replace(/\.ts$/, '.mjs')).sort()) {
    const bytes = archivedInput(name)
    hash.update(JSON.stringify([name, bytes.length])).update(bytes)
  }
  assert.equal(actual, hash.digest('hex'), 'Unrecognized workload digest')
}
