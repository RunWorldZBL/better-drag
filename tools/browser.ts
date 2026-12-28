import assert from 'node:assert/strict'
import { type Browser, chromium } from 'playwright-core'
import { preview } from 'vite'

// Serve only the built fixture on an ephemeral loopback port.
const server = await preview({
  configFile: false,
  root: 'tests/browser',
  build: { outDir: '../../.artifacts/browser' },
  preview: { host: '127.0.0.1', port: 0, open: false },
})
let browser: Browser | undefined
try {
  const address = server.httpServer.address()
  assert(address && typeof address !== 'string')
  const url = `http://127.0.0.1:${address.port}`
  browser = await chromium.launch(
    process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
  )
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 390, height: 844 } })
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(5000)
  await page.goto(url)
  const button = page.getByRole('button', { name: 'Check input' })
  for (const [device, act] of [
    ['mouse', () => button.click()],
    ['touch', () => button.tap()],
    ['keyboard', () => button.press('Enter')],
  ] as const) {
    await act()
    await page.locator('output').getByText(device, { exact: true }).waitFor()
    console.log('Probe passed:', device)
  }
  assert.deepEqual(errors, [])
} finally {
  await browser?.close()
  await server.close()
}
