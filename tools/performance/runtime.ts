import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { build } from 'vite'

export type RuntimeInfo = {
  version: string
  revision: string
  clean: boolean
  runtimeSha256: string
}

export type Sources = { before: RuntimeInfo; after: RuntimeInfo }
export type Environment = {
  os: string
  arch: string
  node: string
  chrome: string
  headless: boolean
}

export type Bindings = {
  drag: typeof import('../../packages/web/src/index.ts').drag
  gestures: typeof import('../../packages/gestures/src/index.ts').gestures
  sortable: typeof import('../../packages/dnd/src/index.ts').sortable
}

export async function fingerprint(files: readonly string[], root = '.') {
  const hash = createHash('sha256')
  for (const file of [...files].sort()) {
    const bytes = await readFile(resolve(root, file))
    hash.update(JSON.stringify([file, bytes.length])).update(bytes)
  }
  return hash.digest('hex')
}

// Both sides use the same bundler and test code. No package scripts run in the other checkout.
export async function runtimeInfo(root = '.'): Promise<RuntimeInfo> {
  const files = []
  for (const module of ['core', 'web', 'gestures', 'dnd']) {
    const dir = `packages/${module}/src`
    for (const path of await readdir(resolve(root, dir), { recursive: true })) {
      if (path.endsWith('.ts')) files.push(`${dir}/${path.replaceAll('\\', '/')}`)
    }
  }
  const git = (...args: string[]) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
  const { version }: { version: unknown } = JSON.parse(
    await readFile(resolve(root, 'publish.json'), 'utf8'),
  )
  assert.ok(typeof version === 'string')
  return {
    version,
    revision: git('rev-parse', 'HEAD'),
    clean: !git('status', '--porcelain', '--', 'packages', 'publish.json'),
    runtimeSha256: await fingerprint(files, root),
  }
}

export async function bundle(root: string, name: 'gestures' | 'dnd' | 'web') {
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
  const output = Array.isArray(result) ? result[0] : result
  assert.ok(output && 'output' in output)
  const chunk = output.output.find((c) => c.type === 'chunk')
  assert.ok(chunk, 'Expected a bundled browser entry')
  return chunk.code
}
