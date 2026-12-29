import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative, resolve, sep } from 'node:path'
import { gzipSync } from 'node:zlib'
import { chromium } from 'playwright-core'
import { build } from 'rolldown'
import { npmEnv } from './npm-env.ts'
import { gzipLimits, sizeReport } from './size-budget.ts'

type BrowserApi = typeof import('../packages/entry/src/index.ts') &
  Partial<typeof import('../packages/entry/src/full.ts')>
declare global {
  interface Window {
    BetterDrag: BrowserApi
    packageGroup: import('../packages/web/src/index.ts').DragGroup
  }
}

const info: {
  filename: string
  entries: Record<string, string>
  sizes: Record<string, { gzip: number }>
  sha256: string
  packageBytes: number
  version: string
  revision: string
} = JSON.parse(readFileSync('.artifacts/artifact.json', 'utf8'))
const tgz = resolve('.artifacts', info.filename)
assert.equal(info.sha256, createHash('sha256').update(readFileSync(tgz)).digest('hex'))
assert.equal(info.packageBytes, readFileSync(tgz).length)
const report = sizeReport(info)
const { before, after, delta } = report.tarball
console.log(`Size comparison: ${report.baseline} → ${info.version} (baseline: ${report.source})`)
console.log(
  `npm tarball: ${before} → ${after} B (Δ ${delta} B, ${((100 * delta) / before).toFixed(2)}%)`,
)
console.log('Individual entries and browser scripts (gzip level 9, bytes)')
console.table(report.entries)

const scripts = [
  'better-drag.esm.js',
  'better-drag.full.esm.js',
  'better-drag.full.min.js',
  'better-drag.min.js',
]
const published = join('browser', info.version)
const generated = join('.artifacts', 'browser-builds')
const expected = ['SHA256SUMS', ...scripts]
for (const directory of [published, generated]) {
  assert.deepEqual(readdirSync(directory).sort(), expected, directory)
}
const sums = scripts.map((file) => {
  const body = readFileSync(join(published, file))
  assert.ok(body.equals(readFileSync(join(generated, file))), `Stale browser build: ${file}`)
  return `${createHash('sha256').update(body).digest('hex')}  ${file}\n`
})
for (const directory of [published, generated]) {
  assert.equal(readFileSync(join(directory, 'SHA256SUMS'), 'utf8'), sums.join(''))
}

const temp = realpathSync(mkdtempSync(join(tmpdir(), 'bd-consumer-')))
const run = (program: string, args: string[]) =>
  execFileSync(program, args, { cwd: temp, stdio: 'inherit', env: npmEnv })
try {
  writeFileSync(
    join(temp, 'package.json'),
    JSON.stringify({ name: 'example', private: true, type: 'module' }),
  )
  run('npm', ['install', '--ignore-scripts', '--no-fund', '--no-audit', '--offline', tgz])
  const installed: { packages: Record<string, unknown> } = JSON.parse(
    readFileSync(join(temp, 'node_modules/.package-lock.json'), 'utf8'),
  )
  assert.deepEqual(Object.keys(installed.packages), ['node_modules/better-drag'])
  const dir = join(temp, 'node_modules/better-drag')
  const pkg: {
    name: string
    version: string
    license: string
    description: string
    peerDependencies: Record<string, string>
    peerDependenciesMeta: Record<string, { optional?: boolean }>
    dependencies?: Record<string, string>
    sideEffects: boolean
    exports: Record<string, unknown>
  } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
  assert.equal(pkg.name, 'better-drag')
  assert.equal(pkg.version, info.version)
  assert.equal(pkg.license, 'MIT')
  assert.deepEqual(readFileSync(join(dir, 'LICENSE')), readFileSync('LICENSE'), 'Packaged LICENSE')
  for (const cdn of ['unpkg', 'jsdelivr']) assert.ok(!Object.hasOwn(pkg, cdn), cdn)
  assert.ok(!existsSync(join(dir, 'dist')), 'Browser builds belong outside npm')
  assert.deepEqual(
    Object.keys(pkg.exports).sort(),
    [...Object.keys(info.entries), './package.json'].sort(),
  )
  for (const [entry, path] of Object.entries(info.entries)) {
    assert.deepEqual(pkg.exports[entry], {
      types: `./${path}.d.ts`,
      import: `./${path}.js`,
      default: `./${path}.js`,
    })
    for (const ext of ['.d.ts', '.js']) assert.ok(existsSync(join(dir, path + ext)), entry + ext)
  }
  assert.deepEqual(Object.keys(pkg.dependencies ?? {}), [])
  assert.equal(pkg.sideEffects, false)
  assert.match(pkg.description, /framework.agnostic/i)
  assert.deepEqual(Object.keys(pkg.peerDependencies).sort(), ['react', 'react-native', 'vue'])
  // npm resolves peers for the whole package, including unimported entries.
  // A Vue 3.5 minimum here prevents Vue 2 and 3.4 apps using the Web API from installing.
  assert.equal(pkg.peerDependencies.vue, '*')
  assert.deepEqual(pkg.exports['./vue'], {
    types: './vue/index.d.ts',
    import: './vue/index.js',
    default: './vue/index.js',
  })
  const vue = join(dir, 'vue')
  const files = readdirSync(vue).sort()
  assert.deepEqual(files, ['index.d.ts', 'index.js'])
  const adapter = Buffer.concat(files.map((file) => readFileSync(join(vue, file))))
  assert.ok(
    gzipSync(adapter, { level: 9 }).length <= 2048,
    'Keep Vue JS and types within 2 KiB gzip',
  )
  for (const peer of Object.keys(pkg.peerDependencies)) {
    assert.equal(pkg.peerDependenciesMeta[peer]?.optional, true, peer)
  }
  for (const entry of ['angular', 'svelte', 'solid']) {
    assert.ok(!existsSync(join(dir, entry)))
    assert.ok(!Object.hasOwn(pkg.exports, `./${entry}`), `Keep ${entry} outside the main tarball`)
  }
  const consumer = `import { drag, createDragSession, type WebDragOptions } from 'better-drag'
import { createGestures } from 'better-drag/gestures/model'
import { transfer } from 'better-drag/dnd/model'
import { sortable, gestures, createDevTools, createPreviewQueue } from 'better-drag/full'
import { createDragSession as create } from 'better-drag/core'
const options: WebDragOptions = { axis: 'free', bounds:'parent' }
const session=createDragSession({inertia:true})
session.down({x:0,y:0,time:0})
session.move({x:73,y:42,time:30})
if(session.position.x!==73||session.position.y!==42||create!==createDragSession)throw Error('session failed')
for(const fn of [drag,createGestures,transfer,sortable,gestures,createDevTools,createPreviewQueue])if(typeof fn!=='function')throw Error('missing export')
if(typeof document!=='undefined')drag('.box', options)
`
  writeFileSync(join(temp, 'usage.ts'), consumer)
  run('node', ['usage.ts'])
  const tsc = resolve('node_modules/typescript/bin/tsc')
  const typecheck = (...paths: string[]) =>
    run('node', [
      tsc,
      '--ignoreConfig',
      '--noEmit',
      '--strict',
      '--exactOptionalPropertyTypes',
      '--target',
      'ES2022',
      '--module',
      'NodeNext',
      '--moduleResolution',
      'NodeNext',
      ...paths,
    ])
  const docs = [
    'README.md',
    'README.en.md',
    'docs/web.md',
    'docs/tools.md',
    'docs/dnd.md',
    'docs/gestures.md',
  ]
  const snippets: string[] = []
  for (const path of docs) {
    const input = readFileSync(path, 'utf8')
    const blocks = Array.from(input.matchAll(/^`{3}(tsx?)\n([\s\S]*?)^`{3}/gm))
    if (path.startsWith('README')) {
      const packed = readFileSync(join(dir, path), 'utf8')
      const repo = 'https://github.com/RunWorldZBL/better-drag'
      assert.ok(packed.includes(`${repo}/tree/${info.revision}/browser/${info.version}`), path)
      assert.ok(packed.includes(`${repo}/blob/${info.revision}/docs/changes.md`), path)
      assert.ok(packed.includes(`npm install ./${info.filename}`), path)
      assert.ok(packed.includes('npm install better-drag@1.0.0'), path)
      assert.doesNotMatch(packed, /\{\{|docs\/brand\/|better-drag\/dist\//)
      const examples = Array.from(packed.matchAll(/^`{3}(tsx?)\n([\s\S]*?)^`{3}/gm))
      assert.ok(examples.length, `No packaged example in ${path}`)
      // Keep exercising the complete GitHub examples and the shorter npm examples.
      assert.ok(blocks[0]?.[2] && blocks[1]?.[2], 'Expected two example blocks')
      blocks[0][2] += `\n${blocks[1][2]}`
      blocks.splice(1, 1)
      blocks.push(...examples)
    }
    for (const [_, language, body] of blocks) {
      assert.ok(language && body)
      const file = `example-${snippets.length}.${language}`
      writeFileSync(join(temp, file), body)
      snippets.push(file)
    }
  }
  assert.ok(snippets.length >= 7)
  typecheck('usage.ts')
  writeFileSync(join(temp, 'minimal.ts'), "import { drag } from 'better-drag'; drag('#box')")
  const output = await build({
    input: join(temp, 'minimal.ts'),
    write: false,
    output: { format: 'esm', minify: true },
  })
  const text = output.output[0].code
  assert.doesNotMatch(
    text,
    /createPreviewQueue|onGesture|aria-grabbed|application\/json|devtools\/|react-dom|useDragEffect|vDrag|vue/,
  )
  assert.ok(text.length < 45000)
  // Measure each named hook from the installed tarball without its framework.
  // Check external imports as well as bundled modules: neither may leak the other adapter.
  for (const framework of ['react', 'vue'] as const) {
    const input = join(temp, `use-drag-${framework}.ts`)
    writeFileSync(
      input,
      `import { useDrag } from 'better-drag/${framework}'; export const hook = useDrag`,
    )
    const { output } = await build({
      input,
      external: [/^react($|\/)/, /^react-native($|\/)/, /^vue($|\/)/],
      write: false,
      output: { format: 'esm', minify: true },
    })
    const [chunk] = output
    assert.ok(output.length === 1 && chunk.type === 'chunk')
    assert.ok(chunk.imports.includes(framework))
    for (const name of chunk.imports)
      assert.ok(name === framework || name.startsWith(`${framework}/`), name)
    const directories = new Set<string>()
    for (const [id, module] of Object.entries(chunk.modules)) {
      if (id === input || !module.renderedLength) continue
      const directory = relative(dir, id).split(sep)[0]
      assert.ok(directory)
      directories.add(directory)
      if (directory === framework) assert.deepEqual(module.renderedExports, ['useDrag'])
    }
    assert.deepEqual(directories, new Set(['core', 'web', framework]))
    const gzip = gzipSync(chunk.code, { level: 9 }).length
    const limit = gzipLimits[`./${framework}`]
    assert.ok(gzip <= limit, `${framework} useDrag: ${gzip} gzip bytes exceeds ${limit}`)
    console.log(`${framework} useDrag: ${gzip} gzip bytes without framework`)
  }
  for (const dep of ['@types', 'react', 'react-dom', 'react-native']) {
    symlinkSync(resolve('node_modules', dep), join(temp, 'node_modules', dep), 'dir')
  }
  writeFileSync(
    join(temp, 'react.mts'),
    `import { Draggable, useDrag } from 'better-drag/react'
import { createElement } from 'react'
export function Card(){ const binding=useDrag<HTMLButtonElement>({axis:'x'});return createElement('button',{ref:binding.ref})}
export const node=createElement(Draggable,{options:{bounds:'parent'}})`,
  )
  typecheck('react.mts', '--jsx', 'react-jsx', ...snippets)
  assert.ok(pkg.exports['./react-native'])
  writeFileSync(
    join(temp, 'native.mts'),
    `import { createNativeDrag, NativeDragView, useNativeDrag, useNativeGestures, NativeGestureView } from 'better-drag/react-native'
export const api = [createNativeDrag, NativeDragView, useNativeDrag, useNativeGestures, NativeGestureView]`,
  )
  typecheck('--skipLibCheck', '--lib', 'es2022', 'native.mts')
  // Verify existing consumers above without Vue, then check the opt-in subpath.
  symlinkSync(resolve('tests/vue/node_modules/vue'), join(temp, 'node_modules/vue'), 'dir')
  copyFileSync('tests/vue/ssr.ts', join(temp, 'ssr.ts'))
  typecheck('--types', 'node', 'ssr.ts')
  writeFileSync(join(temp, 'effect.ts'), "export { useDragEffect } from 'better-drag/vue'")
  const effect = await build({
    input: join(temp, 'effect.ts'),
    external: ['vue'],
    write: false,
    output: { format: 'esm', minify: true },
  })
  assert.match(effect.output[0].code, /useDragEffect/)
  assert.ok(effect.output[0].code.length < 1000, 'A custom effect should not bundle drag')
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  try {
    for (const file of scripts) {
      const full = file.includes('.full.')
      const page = await browser.newPage()
      const url = `https://browser.invalid/${info.version}/${file}`
      const body = readFileSync(join(published, file))
      const requests: string[] = []
      // Only the checked-in standalone file is available. No network or extra chunks.
      await page.context().setOffline(true)
      await page.route('**/*', (route) => {
        requests.push(route.request().url())
        if (route.request().url() !== url) return route.abort()
        return route.fulfill({
          body,
          contentType: 'text/javascript',
          headers: { 'Access-Control-Allow-Origin': '*' },
        })
      })
      await page.setContent('<button id="drag">Drag</button>')
      const esm = file.endsWith('.esm.js')
      if (!esm) await page.addScriptTag({ url })
      const exports = await page.evaluate(
        async (source) => {
          const api: BrowserApi = source ? await import(source) : window.BetterDrag
          window.packageGroup = api.drag('#drag')
          return (['sortable', 'gestures', 'createDevTools', 'createPreviewQueue'] as const).map(
            (name) => typeof api[name],
          )
        },
        esm ? url : null,
      )
      assert.deepEqual(exports, Array(4).fill(full ? 'function' : 'undefined'), file)
      await page.mouse.move(16, 16)
      await page.mouse.down()
      await page.mouse.move(92, 85)
      await page.mouse.up()
      assert.deepEqual(await page.evaluate(() => window.packageGroup.at(0)?.position), {
        x: 76,
        y: 69,
      })
      assert.deepEqual(requests, [url])
      await page.close()
    }
  } finally {
    await browser.close()
  }
  console.log(
    'Offline npm consumer, MIT license, standalone browser scripts and ESM, NodeNext types and tree shaking passed.',
  )
} finally {
  rmSync(temp, { recursive: true, force: true })
}
