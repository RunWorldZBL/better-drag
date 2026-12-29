import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  globSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { build } from 'rolldown'
import { minifySync } from 'rolldown/utils'
import { buildVueStarter } from './build-vue.ts'
import { recompress } from './compression/index.ts'
import { npmEnv } from './npm-env.ts'
import { checkPackageSize, checkSize } from './size-budget.ts'

const output = resolve('.artifacts')
const stage = join(output, 'package')
const browser = join(output, 'browser-builds')
const manifest: {
  name: string
  version: string
  exports: Record<string, string | { types: string; import: string; default: string }>
} = JSON.parse(readFileSync('publish.json', 'utf8'))
rmSync(stage, { recursive: true, force: true })
rmSync(browser, { recursive: true, force: true })
mkdirSync(browser, { recursive: true })
execFileSync(
  process.execPath,
  ['node_modules/typescript/bin/tsc', '--project', 'tsconfig.build.json'],
  { stdio: 'inherit' },
)
for (const file of globSync('**/*.d.ts', { cwd: stage })) {
  const path = join(stage, file)
  const decl = readFileSync(path, 'utf8').replace(/(['"])(\.\.?\/[^'"\n]+)\.tsx?\1/g, '$1$2.js$1')
  writeFileSync(path, decl)
}
// Compile against the package declarations so Vue stays outside the core project.
execFileSync(process.execPath, ['node_modules/typescript/bin/tsc', '-p', 'adapters/vue'], {
  stdio: 'inherit',
})
// Keep module boundaries and identifiers intact for consumers and tree shaking.
for (const file of globSync('**/*.js', { cwd: stage })) {
  const path = join(stage, file)
  const result = minifySync(file, readFileSync(path, 'utf8'), { compress: false, mangle: false })
  if (result.errors.length) throw new AggregateError(result.errors, `Could not compact ${file}`)
  writeFileSync(path, result.code)
}

const entries = {
  '.': 'entry/src/index',
  './core': 'core/src/index',
  './web': 'web/src/index',
  './react': 'react/src/index',
  './vue': 'vue/index',
  './gestures': 'gestures/src/index',
  './gestures/model': 'gestures/src/model',
  './dnd': 'dnd/src/index',
  './dnd/model': 'dnd/src/model',
  './async': 'async/src/index',
  './devtools': 'devtools/src/index',
  './full': 'entry/src/full',
  './react-native': 'react-native/src/index',
}
manifest.exports = {}
const sizes: Record<string, ReturnType<typeof size>> = {}
for (const [key, path] of Object.entries(entries)) {
  const js = `./${path}.js`
  const dts = `./${path}.d.ts`
  if (!existsSync(join(stage, dts))) throw new Error(`Missing ${dts}`)
  manifest.exports[key] = { types: dts, import: js, default: js }
}
// Write exports before measuring the Vue entry, which imports this package by name.
manifest.exports['./package.json'] = './package.json'
writeFileSync(join(stage, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)
for (const [key, path] of Object.entries(entries)) {
  const input = join(stage, `${path}.js`)
  const esm = await bundle(input, 'es')
  sizes[key] = size(esm)
  if (key === '.' || key === './full') {
    const name = key === '.' ? 'better-drag' : 'better-drag.full'
    const script = await bundle(input, 'iife')
    writeFileSync(join(browser, `${name}.min.js`), script)
    writeFileSync(join(browser, `${name}.esm.js`), esm)
    sizes[`${name}.min.js`] = size(script)
  }
}
checkSize(sizes)
const sums = globSync('*.js', { cwd: browser })
  .sort()
  .map((name) => {
    const hash = createHash('sha256')
      .update(readFileSync(join(browser, name)))
      .digest('hex')
    return `${hash}  ${name}\n`
  })
writeFileSync(join(browser, 'SHA256SUMS'), sums.join(''))

const published = join('browser', manifest.version)
const generated = readdirSync(browser).sort()
if (
  !existsSync(published) ||
  readdirSync(published).length !== generated.length ||
  generated.some((name) => {
    const file = join(published, name)
    return !existsSync(file) || !readFileSync(file).equals(readFileSync(join(browser, name)))
  })
) {
  throw Error(
    `Review .artifacts/browser-builds and update ${published} with all four scripts and SHA256SUMS`,
  )
}

const revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
copyFileSync('LICENSE', join(stage, 'LICENSE'))
for (const file of ['README.md', 'README.en.md']) {
  const readme = readFileSync(join('tools/npm-readme', file), 'utf8')
    .replaceAll('{{version}}', manifest.version)
    .replaceAll('{{revision}}', revision)
  if (!readme.includes(`./better-drag-${manifest.version}.tgz`))
    throw Error(`Update the package version in ${file}`)
  writeFileSync(join(stage, file), readme)
}
const packed = join(output, 'npm-pack')
mkdirSync(packed, { recursive: true })
const [pack]: { filename: string }[] = JSON.parse(
  execFileSync('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', packed], {
    cwd: stage,
    env: npmEnv,
    encoding: 'utf8',
  }),
)
if (!pack) throw Error('npm pack did not produce an artifact')
const data = await recompress(readFileSync(join(packed, pack.filename)))
rmSync(join(packed, pack.filename))
checkPackageSize(data.length)
writeFileSync(join(output, pack.filename), data)
buildVueStarter(output, manifest.version, pack.filename, data)
const sha256 = createHash('sha256').update(data).digest('hex')
const dirty = Boolean(
  execFileSync(
    'git',
    [
      'status',
      '--porcelain',
      '--',
      'packages',
      'adapters/vue/src',
      'adapters/vue/tsconfig.json',
      'tests/vue/package-lock.json',
      'tests/vue/archive.ts',
      'tools/build-vue.ts',
      'examples/starters/vue',
      'publish.json',
      'tsconfig.build.json',
      'tools/build.ts',
      'tools/size-budget.ts',
      'tools/npm-env.ts',
      'pnpm-lock.yaml',
      'tsconfig.json',
      'LICENSE',
      'tools/npm-readme',
      'tools/compression',
      published,
    ],
    { encoding: 'utf8' },
  ).trim(),
)
const info = {
  name: manifest.name,
  version: manifest.version,
  revision,
  dirty,
  sha256,
  filename: pack.filename,
  entries,
  sizes,
  packageBytes: data.length,
}
writeFileSync(join(output, 'artifact.json'), `${JSON.stringify(info, null, 2)}\n`)
console.log(
  pack.filename,
  `${data.length} B packed`,
  `${Object.keys(entries).length} entries`,
  dirty ? '(local changes)' : revision.slice(0, 10),
)
console.table(sizes)

function size(code: string) {
  return { bytes: Buffer.byteLength(code), gzip: gzipSync(code, { level: 9 }).length }
}
async function bundle(input: string, format: 'es' | 'iife') {
  const result = await build({
    input,
    external: [/^react($|\/)/, /^react-native($|\/)/, /^vue($|\/)/],
    write: false,
    output: { format, minify: true, ...(format === 'iife' ? { name: 'BetterDrag' } : {}) },
  })
  const chunks = result.output.filter((entry) => entry.type === 'chunk')
  if (chunks.length !== 1 || !chunks[0]) throw new Error('Expected a standalone bundle')
  return chunks[0].code
}
