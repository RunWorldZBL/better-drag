import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { zipSync } from '../tests/vue/archive.ts'
import { npmEnv } from './npm-env.ts'

const output = resolve('.artifacts')
const stage = join(output, 'vue-package')
rmSync(stage, { recursive: true, force: true })
mkdirSync(stage, { recursive: true })
execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'adapters/vue'], {
  stdio: 'inherit',
})
for (const file of ['package.json', 'README.md'])
  copyFileSync(join('adapters/vue', file), join(stage, file))
copyFileSync('LICENSE', join(stage, 'LICENSE'))
const [pack]: { filename: string; version: string }[] = JSON.parse(
  execFileSync('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', output], {
    cwd: stage,
    env: npmEnv,
    encoding: 'utf8',
  }),
)
if (!pack) throw Error('Missing Vue package')
const archive = readFileSync(join(output, pack.filename))
console.log(pack.filename, createHash('sha256').update(archive).digest('hex'))
const starter = 'examples/starters/vue'
const entries: Record<string, Uint8Array> = { [pack.filename]: archive }
for (const file of [
  'App.vue',
  'LICENSE',
  'README.md',
  'index.html',
  'main.ts',
  'package.json',
  'package-lock.json',
  'style.css',
  'tsconfig.json',
  'vite.config.ts',
]) {
  const data = readFileSync(join(starter, file))
  if (file === 'package-lock.json') {
    // A local rebuild can change the tarball without changing the development version.
    const lock = JSON.parse(data.toString())
    const adapter = lock.packages['node_modules/@better-drag/vue']
    if (adapter.resolved !== `file:${pack.filename}`) throw Error('Update the Vue starter version')
    adapter.integrity = `sha512-${createHash('sha512').update(archive).digest('base64')}`
    entries[file] = Buffer.from(`${JSON.stringify(lock, null, 2)}\n`)
  } else entries[file] = data
}
const filename = `better-drag-vue-starter-${pack.version}.zip`
const zip = zipSync(entries, { mtime: new Date(2020, 0, 1), level: 9 })
writeFileSync(join(output, filename), zip)
console.log(filename, createHash('sha256').update(zip).digest('hex'))
