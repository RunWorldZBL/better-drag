import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { createServer, preview } from 'vite'
import { unzipSync } from '../tests/vue/archive.ts'
import { npmEnv } from './npm-env.ts'

declare const events: string[]
declare const effects: string[]
declare function changeTarget(next: 'A' | 'B'): void
declare function relocate(): void
declare function update(name: string): void
declare function replace(): void
declare function active(): boolean
declare function unmount(): void

test('Vue attaches one controller per element, cancels on replacement and detaches on unmount', async (t) => {
  const server = await createServer({
    configFile: false,
    root: resolve('tests/vue'),
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    logLevel: 'error',
    resolve: {
      dedupe: ['vue'],
      alias: {
        'better-drag/vue': resolve('.artifacts/package/vue/index.js'),
        'better-drag': resolve('.artifacts/package/entry/src/index.js'),
      },
    },
  })
  await server.listen()
  t.after(() => server.close())
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  const url = server.resolvedUrls?.local[0]
  assert.ok(url)
  await page.goto(url)
  const card = page.locator('#card')
  await card.waitFor({ timeout: 3000 })
  await card.press('ArrowRight')
  assert.deepEqual(await page.evaluate(() => events), ['A 10,0'])
  const old = await card.elementHandle()
  await page.mouse.move(25, 16)
  await page.mouse.down()
  await page.mouse.move(45, 26)
  await page.evaluate(() => update('B'))
  assert.equal(await card.getAttribute('tabindex'), null)
  await page.mouse.move(75, 46)
  assert.deepEqual(await page.evaluate(() => events.slice(-2)), ['A 30,10', 'B 60,30'])
  await page.evaluate(() => replace())
  await page.mouse.up()
  assert.deepEqual(await page.evaluate(() => effects), [
    'mount Drag 0',
    'cleanup Drag 0',
    'mount Drag 1',
  ])
  assert.deepEqual(await page.evaluate(() => events.slice(-3)), ['B 60,30', 'B 10,0', 'destroyed'])
  assert.equal(await old.evaluate((el) => el.getAttribute('tabindex')), null)
  await page.evaluate(() => update('C'))
  assert.equal(await card.getAttribute('tabindex'), '0')
  await card.press('ArrowDown')
  assert.equal(await page.evaluate(() => events.at(-1)), 'C 0,10')
  const badge = page.locator('#badge')
  const badgeElement = await badge.elementHandle()
  const offset = () => badge.evaluate((el) => el.getBoundingClientRect().left)
  const start = await offset()
  await badge.press('ArrowRight')
  assert.equal(await offset(), start + 12)
  await page.evaluate(() => relocate())
  assert.equal(await offset(), start + 8)
  await badge.press('ArrowRight')
  assert.equal(await offset(), start + 13)
  for (const [id, expected] of [
    ['grid', '60'],
    ['point', '55'],
  ] as const) {
    await t.test(`retargets an in-flight snap after editing a nested ${id}`, async () => {
      const item = page.locator(`#${id}`)
      const box = await item.boundingBox()
      assert.ok(box)
      await page.mouse.move(box.x + 10, box.y + 8)
      await page.mouse.down()
      await page.mouse.move(box.x + 78, box.y + 8)
      await page.mouse.up()
      await page.waitForFunction((id) => document.getElementById(id)?.textContent !== '-1', id, {
        timeout: 5000,
      })
      assert.equal(await item.textContent(), expected)
    })
  }
  await t.test('replacing a nested handoff target cancels the old recipient', async () => {
    const first = page.locator('#first')
    const second = page.locator('#second')
    const box = await page.locator('#source').boundingBox()
    assert.ok(box)
    await page.evaluate(() => changeTarget('A'))
    await page.mouse.move(box.x + 10, box.y + 8)
    await page.mouse.down()
    await page.mouse.move(box.x + 78, box.y + 8)
    assert.equal((await first.boundingBox())?.x, box.x + 68)
    await page.evaluate(() => changeTarget('B'))
    await page.mouse.move(box.x + 110, box.y + 8)
    await page.mouse.up()
    assert.equal((await first.boundingBox())?.x, box.x)
    assert.equal((await second.boundingBox())?.x, box.x + 32)
  })
  await page.evaluate(() => unmount())
  assert.equal(await badgeElement.evaluate((el) => el.getAttribute('tabindex')), null)
  assert.equal(await page.evaluate(() => active()), false)
  assert.deepEqual(await page.evaluate(() => effects), [
    'mount Drag 0',
    'cleanup Drag 0',
    'mount Drag 1',
    'cleanup Drag 1',
  ])
  assert.deepEqual(errors, [])
})

test('the Vue starter ZIP installs, renders on the server and builds a working production app', async (t) => {
  const { version, filename } = JSON.parse(readFileSync('.artifacts/artifact.json', 'utf8'))
  const zip = readFileSync(`.artifacts/better-drag-vue-starter-${version}.zip`)
  const root = mkdtempSync(resolve('.artifacts/vue-consumer-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  for (const [name, file] of Object.entries(unzipSync(zip))) {
    assert.match(name, /^[\w.-]+$/)
    writeFileSync(join(root, name), file)
  }
  const tgz = readFileSync(join(root, filename))
  assert.deepEqual(tgz, readFileSync(join('.artifacts', filename)))
  const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8'))
  assert.equal(
    lock.packages['node_modules/better-drag'].integrity,
    `sha512-${createHash('sha512').update(tgz).digest('base64')}`,
  )
  const options = { cwd: root, env: npmEnv, stdio: 'inherit' } as const
  execFileSync('npm', ['ci', '--ignore-scripts', '--no-fund', '--no-audit'], options)
  for (const file of ['vue/index.js', 'vue/index.d.ts', 'package.json', 'README.md', 'LICENSE']) {
    assert.deepEqual(
      readFileSync(join(root, 'node_modules/better-drag', file)),
      readFileSync(join('.artifacts/package', file)),
    )
  }
  execFileSync('npm', ['run', 'build'], options)
  copyFileSync('tests/vue/ssr.ts', join(root, 'ssr.ts'))
  execFileSync(process.execPath, ['ssr.ts'], options)
  const server = await preview({
    root,
    configFile: false,
    preview: { host: '127.0.0.1', port: 0 },
    logLevel: 'error',
  })
  t.after(() => server.close())
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 360, height: 720 } })
  const url = server.resolvedUrls?.local[0]
  assert.ok(url)
  await page.goto(url)
  const tiles = page.locator('.tile')
  const free = tiles.first()
  const rail = tiles.last()
  const start = await free.boundingBox()
  assert.ok(start)
  await page.mouse.move(start.x + 10, start.y + 10)
  await page.mouse.down()
  await page.mouse.move(start.x + 80, start.y + 60)
  await page.mouse.up()
  assert.deepEqual(await free.boundingBox(), { ...start, x: start.x + 70, y: start.y + 50 })
  await page.getByRole('button').click()
  assert.deepEqual(await free.boundingBox(), start)
  const origin = await rail.boundingBox()
  assert.ok(origin)
  await rail.press('ArrowRight')
  await page.getByRole('combobox').selectOption('25')
  await rail.press('ArrowRight')
  await rail.press('ArrowDown')
  assert.deepEqual(await rail.boundingBox(), { ...origin, x: origin.x + 35 })
  await free.press('ArrowDown')
  assert.deepEqual(await free.boundingBox(), { ...start, y: start.y + 25 })
})
