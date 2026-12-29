import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { zipSync } from '../tests/vue/archive.ts'

export function buildVueStarter(output: string, version: string, tarball: string, archive: Buffer) {
  const starter = 'examples/starters/vue'
  const entries: Record<string, Uint8Array> = { [tarball]: archive }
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
      const library = lock.packages['node_modules/better-drag']
      if (library.resolved !== `file:${tarball}`) throw Error('Update the Vue starter version')
      library.integrity = `sha512-${createHash('sha512').update(archive).digest('base64')}`
      entries[file] = Buffer.from(`${JSON.stringify(lock, null, 2)}\n`)
    } else entries[file] = data
  }
  const filename = `better-drag-vue-starter-${version}.zip`
  const zip = zipSync(entries, { mtime: new Date(2020, 0, 1), level: 9 })
  writeFileSync(join(output, filename), zip)
  console.log(filename, createHash('sha256').update(zip).digest('hex'))
}
