import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'
import { npmEnv } from '../npm-env.ts'

// Isolate the build-only WASM tool from the lockfile used by performance runs.
// A fresh checkout can type-check before this build dependency is installed.
function compressor() {
  const cwd = import.meta.dirname
  const fingerprint = createHash('sha256')
    .update(readFileSync(join(cwd, 'package.json')))
    .update(readFileSync(join(cwd, 'package-lock.json')))
    .digest('hex')
  const installed = join(cwd, 'node_modules')
  const stamp = join(installed, '.compression-tooling')
  if (
    !existsSync(stamp) ||
    readFileSync(stamp, 'utf8') !== fingerprint ||
    !existsSync(join(installed, '@gfx/zopfli/package.json'))
  ) {
    execFileSync('npm', ['ci', '--include=dev', '--ignore-scripts', '--no-audit', '--no-fund'], {
      cwd,
      env: npmEnv,
      stdio: 'inherit',
    })
    writeFileSync(stamp, fingerprint)
  }
  const zopfli: {
    gzipAsync(input: Buffer, options: { numiterations: number }): Promise<Uint8Array>
  } = createRequire(import.meta.url)('@gfx/zopfli')
  return zopfli
}

export async function recompress(packed: Buffer) {
  // Keep npm's tar headers, permissions, file order and contents byte-for-byte.
  const tar = gunzipSync(packed)
  const gzip = Buffer.from(await compressor().gzipAsync(tar, { numiterations: 15 }))
  if (!gunzipSync(gzip).equals(tar)) throw Error('Compressed tar differs from npm pack')
  return gzip
}
