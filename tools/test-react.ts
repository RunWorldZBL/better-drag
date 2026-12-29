import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

// Globals installed by tests/react/app.tsx in the Playwright page.
declare const framesLog: { renders: number; log: string[] }
declare function show(label: string): void
declare function unmount(): void

test('React strict mode, render count, prop updates during drag, primitive, and unmount', async (t) => {
  const server = await createServer({
    configFile: false,
    server: { host: '127.0.0.1', port: 0, hmr: false, watch: null },
    logLevel: 'error',
    optimizeDeps: {
      entries: ['tests/react/index.html'],
      include: ['react', 'react-dom/client', 'react/jsx-runtime'],
    },
  })
  await server.listen()
  t.after(() => server.close())
  const browser = await chromium.launch({ channel: 'chrome', headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage()
  const errors: string[] = []
  page.on('pageerror', (e) => errors.push(e.message))
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(msg.text())
  })
  const url = server.resolvedUrls?.local[0]
  assert.ok(url, 'Vite must serve the React fixture locally')
  await page.goto(new URL('tests/react/', url).href)
  await page.waitForSelector('#draggable', { timeout: 3000 })
  await page.locator('#primitive').focus()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowRight')
  assert.equal(
    await page.locator('#primitive').evaluate((el) => el.getBoundingClientRect().left),
    18,
  )
  const renders = await page.evaluate(() => framesLog.renders)
  await page.mouse.move(20, 18)
  await page.mouse.down()
  await page.mouse.move(70, 80, { steps: 10 })
  assert.equal(await page.evaluate(() => framesLog.renders), renders)
  await page.evaluate(() => show('B'))
  await page.waitForFunction((r) => framesLog.renders > r, renders)
  await page.mouse.move(95, 98)
  assert.deepEqual(await page.evaluate(() => framesLog.log.slice(-2)), ['A 50,62', 'B 75,80'])
  await page.evaluate(() => unmount())
  await page.mouse.up()
  assert.deepEqual(await page.evaluate(() => framesLog.log.slice(-2)), ['B 0,0', 'destroyed'])
  assert.deepEqual(errors, [])
})
