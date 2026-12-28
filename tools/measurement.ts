import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { sep } from 'node:path'
import { archivedInput } from './performance/archive.ts'

export async function sourceDigest(source: 'current' | 'archive' = 'current') {
  const archived = source === 'archive'
  const hash = createHash('sha256')
  const files = [
    archived ? 'tools/benchmark.mjs' : 'tools/benchmark.ts',
    'tests/performance/app.tsx',
    archived ? 'tools/measurement.mjs' : 'tools/measurement.ts',
    'pnpm-lock.yaml',
  ]
  for (const name of ['core', 'web', 'gestures', 'react']) {
    const directory = `packages/${name}/src`
    for (const path of await readdir(directory, { recursive: true })) {
      if (/\.tsx?$/.test(path)) files.push(`${directory}/${path.split(sep).join('/')}`)
    }
  }
  for (const path of files.sort())
    hash.update(path).update(archived ? archivedInput(path) : await readFile(path))
  return hash.digest('hex')
}

export async function matchesBenchmark(digest: string) {
  return digest === (await sourceDigest()) || digest === (await sourceDigest('archive'))
}
