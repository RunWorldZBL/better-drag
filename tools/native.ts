import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const workspace = resolve(root, '.local/native')
const app = resolve(workspace, 'BetterDragNative')
mkdirSync(workspace, { recursive: true })
const env = {
  ...process.env,
  CI: '1',
  COCOAPODS_DISABLE_STATS: '1',
  npm_config_cache: resolve(workspace, 'npm-cache'),
  GRADLE_USER_HOME: resolve(workspace, 'gradle'),
}
function run(bin: string, args: string[], cwd = app) {
  const result = spawnSync(bin, args, { cwd, env, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) process.exit(result.status ?? 1)
}
if (!existsSync(resolve(app, 'package.json'))) {
  run(
    'npm',
    [
      'exec',
      '--yes',
      '--package=@react-native-community/cli@21.1.2',
      '--',
      'rnc-cli',
      'init',
      'BetterDragNative',
      '--version',
      '0.89.1',
      '--pm',
      'npm',
      '--install-pods',
      'false',
      '--skip-git-init',
    ],
    workspace,
  )
}
if (!existsSync(resolve(app, 'node_modules/react-native'))) run('npm', ['install'])
for (const folder of ['core', 'gestures', 'react-native']) {
  const src = `packages/${folder}/src`
  cpSync(resolve(root, src), resolve(app, src), { recursive: true })
}
for (const file of [
  'tests/native/render.test.tsx',
  'tests/native/TransformProbe.tsx',
  'examples/native/App.tsx',
]) {
  if (existsSync(resolve(root, file))) cpSync(resolve(root, file), resolve(app, file))
}
const probe = process.argv[2] === 'ios' || process.argv[2] === 'android-probe'
const entry = probe ? 'tests/native/TransformProbe' : 'examples/native/App'
writeFileSync(resolve(app, 'App.tsx'), `export {default} from './${entry}.tsx'\n`)
if (process.argv[2] === 'test') {
  writeFileSync(
    resolve(app, 'tsconfig.native.json'),
    JSON.stringify({
      extends: '@react-native/typescript-config',
      compilerOptions: { jsx: 'react-jsx' },
      include: ['App.tsx', 'tests/native/**/*.tsx'],
    }),
  )
  run('node_modules/.bin/tsc', ['-p', 'tsconfig.native.json'])
  run('node_modules/.bin/jest', ['--runInBand', '--runTestsByPath', 'tests/native/render.test.tsx'])
}
if (process.argv[2] === 'android' || process.argv[2] === 'android-probe') {
  const abi = process.env.BETTER_DRAG_ABI ?? 'arm64-v8a'
  run(
    './gradlew',
    [
      '--no-daemon',
      '--max-workers',
      '4',
      `-PreactNativeArchitectures=${abi}`,
      ':app:assembleRelease',
    ],
    resolve(app, 'android'),
  )
}
if (process.argv[2] === 'ios') {
  const sim = process.argv[3]
  if (!sim || !/^[\da-f-]{36}$/i.test(sim))
    throw new Error('Pass the UDID of a dedicated iOS Simulator')
  const ios = resolve(app, 'ios')
  if (!existsSync(resolve(ios, 'Podfile.lock'))) run('pod', ['install'], ios)
  run(process.env.BETTER_DRAG_RUBY ?? 'ruby', [resolve(root, 'tools/native-ios.rb')], root)
  run(
    'xcodebuild',
    [
      '-workspace',
      'BetterDragNative.xcworkspace',
      '-scheme',
      'NativeSmoke',
      '-configuration',
      'Release',
      '-sdk',
      'iphonesimulator',
      '-destination',
      `platform=iOS Simulator,id=${sim}`,
      '-derivedDataPath',
      resolve(workspace, 'DerivedData'),
      '-parallel-testing-enabled',
      'NO',
      '-jobs',
      '4',
      'CODE_SIGNING_ALLOWED=NO',
      'CODE_SIGNING_REQUIRED=NO',
      'ONLY_ACTIVE_ARCH=YES',
      'COMPILER_INDEX_STORE_ENABLE=NO',
      'test',
    ],
    ios,
  )
}
