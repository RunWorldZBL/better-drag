import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  globSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { gzipSync } from 'node:zlib'
import { build } from 'rolldown'
import { npmEnv } from './npm-env.ts'
import { checkSize } from './size-budget.ts'

const output = resolve('.artifacts')
const stage = join(output, 'package')
const manifest: {
  name: string
  version: string
  exports: Record<string, string | { types: string; import: string; default: string }>
} = JSON.parse(readFileSync('publish.json', 'utf8'))
rmSync(stage, { recursive: true, force: true })
mkdirSync(join(stage, 'dist'), { recursive: true })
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
const entries = {
  '.': 'entry/src/index',
  './core': 'core/src/index',
  './web': 'web/src/index',
  './react': 'react/src/index',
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
  const input = join(stage, js)
  const esm = await bundle(input, 'es')
  sizes[key] = size(esm)
  if (key === '.' || key === './full') {
    const name = key === '.' ? 'better-drag' : 'better-drag.full'
    const script = await bundle(input, 'iife')
    writeFileSync(join(stage, 'dist', `${name}.min.js`), script)
    writeFileSync(join(stage, 'dist', `${name}.esm.js`), esm)
    sizes[`${name}.min.js`] = size(script)
  }
}
manifest.exports['./package.json'] = './package.json'
manifest.exports['./dist/*'] = './dist/*'
checkSize(sizes)
const revision = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
copyFileSync('LICENSE', join(stage, 'LICENSE'))
for (const file of ['README.md', 'README.zh-CN.md']) {
  const readme = readFileSync(file, 'utf8')
    // Keep the label and destination of linked README art without adding
    // images to the install or fetching remote media when reading locally.
    .replace(/!\[([^\]\n]+)\]\(docs\/brand\/[\w.-]+\.(?:png|gif)\)/g, '$1')
    .replace(
      /\]\((docs\/|tests\/|reports\/|GLOSSARY\.md)/g,
      `](https://github.com/RunWorldZBL/better-drag/blob/${revision}/$1`,
    )
  if (!readme.includes(`./better-drag-${manifest.version}.tgz`))
    throw Error(`Update the package version in ${file}`)
  writeFileSync(join(stage, file), readme)
}
writeFileSync(join(stage, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`)
const [pack]: { filename: string; size: number }[] = JSON.parse(
  execFileSync('npm', ['pack', '--ignore-scripts', '--json', '--pack-destination', output], {
    cwd: stage,
    env: npmEnv,
    encoding: 'utf8',
  }),
)
if (!pack) throw Error('npm pack did not produce an artifact')
const data = readFileSync(join(output, pack.filename))
const sha256 = createHash('sha256').update(data).digest('hex')
const dirty = Boolean(
  execFileSync(
    'git',
    [
      'status',
      '--porcelain',
      '--',
      'packages',
      'publish.json',
      'tsconfig.build.json',
      'tools/build.ts',
      'tools/size-budget.ts',
      'tools/npm-env.ts',
      'pnpm-lock.yaml',
      'tsconfig.json',
      'LICENSE',
      'README.md',
      'README.zh-CN.md',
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
  packageBytes: pack.size,
}
writeFileSync(join(output, 'artifact.json'), `${JSON.stringify(info, null, 2)}\n`)
console.log(
  pack.filename,
  `${pack.size} B packed`,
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
    external: [/^react($|\/)/, /^react-native($|\/)/],
    write: false,
    output: { format, minify: true, ...(format === 'iife' ? { name: 'BetterDrag' } : {}) },
  })
  const chunks = result.output.filter((entry) => entry.type === 'chunk')
  if (chunks.length !== 1 || !chunks[0]) throw new Error('Expected a standalone bundle')
  return chunks[0].code
}
