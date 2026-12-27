import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build } from 'vite'

export async function fingerprint(files, root = '.') {
  const hash = createHash('sha256')
  for (const file of [...files].sort()) {
    const bytes = await readFile(resolve(root, file))
    hash.update(JSON.stringify([file, bytes.length])).update(bytes)
  }
  return hash.digest('hex')
}

// Both sides use the same bundler and test code. No package scripts run in the other checkout.
export async function runtimeInfo(root = '.') {
  const files = []
  for (const module of ['core', 'web', 'gestures', 'dnd']) {
    const dir = `packages/${module}/src`
    for (const path of await readdir(resolve(root, dir), { recursive: true })) {
      if (path.endsWith('.ts')) files.push(`${dir}/${path.replaceAll('\\', '/')}`)
    }
  }
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
  return {
    version: JSON.parse(await readFile(resolve(root, 'publish.json'), 'utf8')).version,
    revision: git('rev-parse', 'HEAD'),
    clean: !git('status', '--porcelain', '--', 'packages', 'publish.json'),
    runtimeSha256: await fingerprint(files, root),
  }
}

export async function bundle(root, name) {
  const result = await build({
    configFile: false,
    logLevel: 'error',
    build: {
      write: false,
      lib: {
        entry: resolve(root, 'packages', name, 'src/index.ts'),
        name: 'library',
        formats: ['iife'],
      },
    },
  })
  return (Array.isArray(result) ? result[0] : result).output.find((c) => c.type === 'chunk').code
}
