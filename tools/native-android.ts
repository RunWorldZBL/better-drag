import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const target = process.argv[2] ?? ''
assert.match(target, /^emulator-\d+$/, 'Pass a dedicated emulator serial')
const workspace = resolve(dirname(fileURLToPath(import.meta.url)), '../.local/native')
function adb(...args: string[]) {
  return execFileSync('adb', ['-s', target, ...args], { maxBuffer: 10_000_000, timeout: 90_000 })
}
assert.match(adb('emu', 'avd', 'name').toString(), /^BetterDrag[_-]/, 'Use a BetterDrag test AVD')
const id = 'com.betterdragnative'
const apk = resolve(
  workspace,
  'BetterDragNative/android/app/build/outputs/apk/release/app-release.apk',
)
adb('install', '-r', apk)
adb('shell', 'am', 'start', '-S', '-W', '-n', `${id}/.MainActivity`)
async function screen(expected = 'Draggable tile') {
  for (let attempt = 0; attempt < 5; attempt++) {
    await wait(600)
    const xml = adb('exec-out', 'uiautomator', 'dump', '/dev/tty').toString()
    if (xml.includes(expected) && xml.includes(id)) return xml
  }
  throw new Error('Example not visible on its test AVD')
}
function area(xml: string, token: string) {
  const node = xml.match(/<node\s[^>]*>/g)?.find((node) => node.includes(token))
  assert.ok(node, `Missing ${token}`)
  const matches = /bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(node)
  assert.ok(matches)
  const left = Number(matches[1]),
    top = Number(matches[2]),
    right = Number(matches[3]),
    bottom = Number(matches[4])
  return {
    x: Math.floor((left + right) / 2),
    y: Math.floor((top + bottom) / 2),
    width: right - left,
    height: bottom - top,
  }
}
const before = await screen()
const tile = 'Draggable tile'
const start = area(before, tile)
const dx = Math.round(1.8 * start.width)
const dy = Math.round(1.3 * start.width)
adb(
  'shell',
  'input',
  'swipe',
  String(start.x),
  String(start.y),
  String(start.x + dx),
  String(start.y + dy),
  '540',
)
const after = await screen()
assert.match(after, /X \d+\s+Y \d+/)
const end = area(after, tile)
assert.ok(end.x - start.x > dx * 0.6 && end.y - start.y > dy * 0.6, 'The tile must move on screen')
writeFileSync(resolve(workspace, 'android-drag.png'), adb('exec-out', 'screencap', '-p'))
const reset = area(after, 'text="Reset"')
adb('shell', 'input', 'tap', String(reset.x), String(reset.y))
const restored = await screen()
assert.match(restored, /Ready/)
assert.deepEqual(area(restored, tile), start)
console.log('Android smoke passed: drag, position readout, reset and restored tile bounds.')

// Send a two-slot multitouch sequence to the dedicated emulator, not a JS driver.
// The physical display and kernel axes use different coordinate systems.
async function transform(surface: ReturnType<typeof area>, panFirst: boolean) {
  const size = adb('shell', 'wm', 'size').toString()
  const display = /Physical size: (\d+)x(\d+)/.exec(size)
  assert.ok(
    display && Number(display[1]) < Number(display[2]) && !size.includes('Override size'),
    'Expected an unscaled portrait AVD',
  )
  const axes = adb('shell', 'getevent', '-lp').toString()
  function range(axis: 'X' | 'Y') {
    const match = new RegExp(`ABS_MT_POSITION_${axis}[^\\n]*min 0, max (\\d+)`).exec(axes)
    assert.ok(match, 'Expected a multitouch device')
    return Number(match[1])
  }
  const sx = range('X') / Number(display[1]),
    sy = range('Y') / Number(display[2])
  const radius = Math.round(Math.min(surface.width, surface.height) * 0.21)
  assert.ok(radius > 48, 'Transform surface must be visible')
  const { x, y } = surface
  function frame(...events: string[]) {
    const result = adb('emu', 'event', 'send', ...events, '0:0:0').toString()
    assert.match(result, /^OK/)
  }
  function at(x: number, y: number) {
    return [`3:53:${Math.round(x * sx)}`, `3:54:${Math.round(y * sy)}`]
  }
  // Linux input events: ABS_MT_SLOT, ABS_MT_TRACKING_ID, position, pressure and BTN_TOUCH.
  try {
    frame('3:47:0', '3:57:17', ...at(x - radius * (panFirst ? 1.75 : 1), y), '3:58:512', '1:330:1')
    await wait(100)
    if (panFirst) {
      frame('3:47:0', ...at(x - radius, y))
      await wait(180)
    }
    frame('3:47:1', '3:57:18', ...at(x + radius, y), '3:58:512')
    await wait(100)
    for (let i = 1; i <= 8; i++) {
      const dx = radius * (1 + i / 16),
        dy = (radius * i) / 10
      frame('3:47:0', ...at(x - dx, y - dy), '3:47:1', ...at(x + dx, y + dy))
      await wait(32)
    }
  } finally {
    frame('3:47:1', '3:57:-1')
    await wait(80)
    frame('3:47:0', '3:57:-1', '1:330:0')
  }
}
if (process.argv.includes('--probe')) {
  await transform(area(restored, 'Pinch and rotate surface'), false)
  const rotated = await screen('×')
  const result = /(\d+\.\d+)×\s+(-?\d+)°/.exec(rotated)
  assert.ok(
    result && Number(result[1]) > 1.4 && Number(result[2]) > 14,
    'Expected pinch and clockwise rotation',
  )
  writeFileSync(resolve(workspace, 'android-transform.png'), adb('exec-out', 'screencap', '-p'))
  console.log('Android surface', result[0])
  const probe = area(rotated, 'text="Probe"')
  adb('shell', 'input', 'tap', String(probe.x), String(probe.y))
  const screenWithProbe = await screen('Drag transform surface')
  await transform(area(screenWithProbe, 'Drag transform surface'), true)
  const trace = await screen('probe-phases')
  const order =
    /(?<=text=")start\/update\/end contacts=2 panFirst=true scale=(\d+\.\d+) angle=(-?\d+)/.exec(
      trace,
    )
  assert.ok(
    order && Number(order[1]) > 1.4 && Number(order[2]) > 14,
    'Expected one start after an active pan, updates and one end',
  )
  assert.match(trace, /matches=true/, 'Native touch geometry must match transform output')
  console.log('Android drag transfer', order[0], 'matches=true')
  writeFileSync(resolve(workspace, 'android-transfer.png'), adb('exec-out', 'screencap', '-p'))
}
