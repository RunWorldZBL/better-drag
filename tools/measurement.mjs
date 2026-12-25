import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { sep } from 'node:path'

export async function sourceDigest() {
  const hash = createHash('sha256')
  const files = [
    'tools/benchmark.mjs',
    'tests/performance/app.tsx',
    'tools/measurement.mjs',
    'pnpm-lock.yaml',
  ]
  for (const name of ['core', 'web', 'gestures', 'react']) {
    const directory = `packages/${name}/src`
    for (const path of await readdir(directory, { recursive: true })) {
      if (/\.tsx?$/.test(path)) files.push(`${directory}/${path.split(sep).join('/')}`)
    }
  }
  for (const path of files.sort()) hash.update(path).update(await readFile(path))
  return hash.digest('hex')
}
