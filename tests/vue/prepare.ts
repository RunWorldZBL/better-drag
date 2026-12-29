import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { npmEnv } from '../../tools/npm-env.ts'

// Keep Vue tooling out of the root lockfile used by archived performance runs.
const cwd = import.meta.dirname
const manifest = readFileSync(join(cwd, 'package.json'))
const fingerprint = createHash('sha256')
  .update(manifest)
  .update(readFileSync(join(cwd, 'package-lock.json')))
  .digest('hex')
const installed = join(cwd, 'node_modules')
const stamp = join(installed, '.vue-tooling')
const ready =
  existsSync(stamp) &&
  readFileSync(stamp, 'utf8') === fingerprint &&
  Object.keys(JSON.parse(manifest.toString()).devDependencies).every((name) =>
    existsSync(join(installed, name, 'package.json')),
  )
if (!ready) {
  execFileSync('npm', ['ci', '--ignore-scripts', '--no-audit', '--no-fund'], {
    cwd,
    env: npmEnv,
    stdio: 'inherit',
  })
  writeFileSync(stamp, fingerprint)
}
