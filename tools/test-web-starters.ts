import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { chromium, type Page } from 'playwright-core'
import { preview } from 'vite'

async function exercise(page: Page) {
  const card = page.getByRole('region', { name: 'Draggable card' })
  await card.waitFor()
  const start = await card.boundingBox()
  assert.ok(start)
  await card.hover()
  await page.mouse.down()
  await page.mouse.move(start.x + start.width / 2 + 80, start.y + start.height / 2 + 40, {
    steps: 4,
  })
  await page.mouse.up()
  await page.getByText('X 80 · Y 40', { exact: true }).waitFor()
  const end = await card.boundingBox()
  assert.ok(end)
  assert.equal(Math.round(end.x - start.x), 80)
  assert.equal(Math.round(end.y - start.y), 40)

  await card.press('ArrowRight')
  await page.getByText('X 90 · Y 40', { exact: true }).waitFor()
  await card.press('Shift+ArrowUp')
  await page.getByText('X 90 · Y 0', { exact: true }).waitFor()
  const old = await card.elementHandle()
  assert.ok(old)
  await page.getByRole('button', { name: 'Unmount' }).click()
  await card.waitFor({ state: 'detached' })
  // Even a retained reference must no longer claim keyboard input.
  assert.equal(
    await old.evaluate((element) =>
      element.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', cancelable: true })),
    ),
    true,
  )
  await old.dispose()

  await page.getByRole('button', { name: 'Mount', exact: true }).click()
  await page.getByText('X 0 · Y 0', { exact: true }).waitFor()
  await card.press('ArrowDown')
  await page.getByText('X 0 · Y 10', { exact: true }).waitFor()
}

for (const starter of ['angular', 'svelte', 'solid']) {
  test(`${starter} builds outside the workspace and supports drag, keyboard and remount`, async (t) => {
    const source = join(import.meta.dirname, '../examples/starters', starter)
    const root = mkdtempSync(join(tmpdir(), `better-drag-${starter}-`))
    t.after(() => rmSync(root, { recursive: true, force: true }))
    // Each starter is flat. Copy only its source files, never local dependencies or builds.
    for (const file of readdirSync(source, { withFileTypes: true })) {
      if (file.isFile() && !file.name.startsWith('.')) {
        copyFileSync(join(source, file.name), join(root, file.name))
      }
    }
    execFileSync('npm', ['ci', '--include=dev', '--ignore-scripts', '--no-audit', '--no-fund'], {
      cwd: root,
      stdio: 'inherit',
    })
    execFileSync('npm', ['run', 'build'], { cwd: root, stdio: 'inherit' })
    const server = await preview({
      root,
      configFile: false,
      preview: { host: '127.0.0.1', port: 0, open: false },
    })
    t.after(() => server.close())
    const address = server.httpServer.address()
    assert.ok(address && typeof address !== 'string')
    const browser = await chromium.launch(
      process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
    )
    t.after(() => browser.close())
    const page = await browser.newPage({ viewport: { width: 390, height: 844 } })
    page.setDefaultTimeout(5000)
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.goto(`http://127.0.0.1:${address.port}`)
    await exercise(page)
    assert.deepEqual(errors, [])
  })
}
