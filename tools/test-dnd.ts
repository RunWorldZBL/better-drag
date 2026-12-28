import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { chromium, type Page } from 'playwright-core'
import { build } from 'vite'
import { regressions } from '../tests/dnd-browser/regressions.ts'
import { touchHandles } from '../tests/dnd-browser/touch-handles.ts'

type Fixture = typeof import('../tests/dnd-browser/main.ts')
// Only data crosses the Playwright boundary. Callbacks are installed inside the page.
type MountOptions = Pick<
  Parameters<Fixture['mount']>[0],
  | 'multiple'
  | 'reject'
  | 'failure'
  | 'pending'
  | 'group'
  | 'layout'
  | 'items'
  | 'touchAxis'
  | 'touchHandle'
  | 'handle'
  | 'autoScroll'
> & { copy?: boolean; virtual?: { count: number; size: number } }
declare const window: Window & { dnd: Fixture; clicked: number }

export interface DndDriver {
  page: Page
  setup(html: string, options?: MountOptions): Promise<void>
  down(x?: number, y?: number): Promise<void>
  move(x: number, y: number): Promise<void>
  up(): Promise<void>
  key(key: string): Promise<void>
  order(id?: string): Promise<string | null>
  trace(): Promise<Fixture['log']>
}

// Bundle in memory, with no shared output directory, server or fixed port.
const result = await build({
  configFile: false,
  logLevel: 'error',
  build: {
    write: false,
    lib: { entry: 'tests/dnd-browser/main.ts', name: 'dnd', formats: ['iife'] },
  },
})
const bundle = Array.isArray(result) ? result[0] : result
assert.ok(bundle && 'output' in bundle, 'Expected a Vite build output')
const chunk = bundle.output.find((c) => c.type === 'chunk')
assert.ok(chunk, 'Expected a DND fixture script')
const browser = await chromium.launch(
  process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' },
)
try {
  const page = await browser.newPage({ hasTouch: true, viewport: { width: 840, height: 660 } })
  const errors: string[] = []
  page.on('pageerror', (e) => {
    console.error(e)
    errors.push(e.message)
  })
  page.setDefaultTimeout(4000)
  const setup = async (html: string, options: MountOptions = {}) => {
    await page.goto('about:blank')
    await page.setContent(`<!doctype html><meta name="viewport" content="width=device-width"><style>
 body{margin:20px;display:flex;gap:30px}
 section{width:200px;min-height:120px;background:#eee}
 section>div,#card{height:40px;width:200px}
 </style>${html}`)
    await page.addScriptTag({ content: chunk.code })
    await page.evaluate((opts) => window.dnd.mount(opts), options)
  }
  const rows = '<section id="a"><div>A</div><div>B</div><div>C</div></section>'
  const order = async (id = 'a') => page.locator(`#${id}`).textContent()
  const down = async (x = 60, y = 40) => {
    await page.mouse.move(x, y)
    await page.mouse.down()
  }
  const move = async (x: number, y: number) => page.mouse.move(x, y, { steps: 4 })
  const up = async () => page.mouse.up()
  await setup(rows)
  await down()
  await move(60, 137)
  assert.equal(await order(), 'ABC')
  assert.equal(await page.locator('[data-bd-preview]').count(), 1)
  assert.equal(await page.locator('[data-bd-placeholder]').count(), 1)
  await up()
  assert.equal(await order(), 'BCA')
  assert.equal(await page.locator('[data-bd-preview],[data-bd-placeholder]').count(), 0)

  const board = `${rows}<section id="b"><div>D</div></section>`
  await setup(board, { group: 'tasks', multiple: true })
  await down()
  await move(280, 100)
  await up()
  assert.equal(await order(), 'B')
  assert.equal(await order('b'), 'DAC')
  await setup(board, { group: 'tasks', multiple: true, copy: true })
  await down()
  await move(280, 23)
  await up()
  assert.equal(await order(), 'ABC')
  assert.equal(await order('b'), 'ACD')
  await setup(board, { group: 'tasks', reject: true })
  await down()
  await move(280, 23)
  await up()
  assert.equal(await order(), 'ABC')
  assert.equal(await order('b'), 'D')
  assert.deepEqual(await page.evaluate(() => window.dnd.log), ['rejected'])

  const trace = () => page.evaluate(() => window.dnd.log)
  const free = '<div id="card">A</div><section id="bin"></section>'
  await setup(free)
  await down()
  await move(300, 45)
  await up()
  assert.equal(await order('bin'), 'A')
  assert.deepEqual(await trace(), ['end'])
  await setup(board, { group: 'tasks', failure: true })
  await down()
  await move(280, 60)
  await up()
  assert.deepEqual(await trace(), ['error'])
  assert.equal(await order(), 'ABC')
  await setup(board, { group: 'tasks', pending: true })
  await down()
  await move(280, 60)
  await up()
  await page.evaluate(() => window.dnd.destroy())
  assert.equal(await order(), 'ABC')
  assert.deepEqual(await trace(), ['destroy'])

  await setup(rows)
  const key = (key: string) => page.keyboard.press(key)
  await page.locator('#a>div').first().focus()
  await key('Space')
  await key('ArrowDown')
  await key('Enter')
  assert.equal(await order(), 'BAC')
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'A')
  await key('Enter')
  await key('Home')
  await key('Escape')
  assert.equal(await order(), 'BAC')
  assert.deepEqual(await trace(), ['drop:2', 'escape'])
  await setup(board, { group: 'tasks' })
  await page.locator('#a>div').first().focus()
  await key('Enter')
  await key('Control+ArrowRight')
  await key('End')
  await key('Space')
  assert.equal(await order(), 'BC')
  assert.equal(await order('b'), 'DA')
  await page.evaluate(() => window.dnd.destroy())
  assert.equal(await page.locator('[tabindex]').count(), 0)
  await setup(rows)
  await page.evaluate(() => {
    window.clicked = 0
    document.addEventListener('click', () => window.clicked++)
  })
  await page.mouse.click(60, 40)
  await down()
  await move(78, 68)
  await move(60, 40)
  await up()
  assert.equal(await page.evaluate(() => window.clicked), 1)
  await down()
  await move(60, 134)
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await up()
  assert.equal(await order(), 'ABC')
  assert.equal((await trace()).at(-1), 'blur')

  const tree =
    '<section id="a"><div data-depth="0">A</div><div data-depth="1">B</div><div data-depth="2">C</div><div data-depth="0">D</div></section>'
  await setup(tree, { layout: 'tree' })
  await down()
  await move(84, 175)
  await up()
  assert.equal(await order(), 'DABC')
  const depths = () => page.locator('#a>div').evaluateAll((els) => els.map((e) => e.dataset.depth))
  assert.deepEqual(await depths(), ['0', '1', '2', '3'])
  await page.locator('#a>div').nth(1).focus()
  await key('Enter')
  await key('ArrowLeft')
  await key('Enter')
  assert.deepEqual(await depths(), ['0', '0', '1', '2'])
  await down(40, 80)
  await move(68, 132)
  await up()
  assert.equal(await order(), 'DABC')
  assert.equal((await trace()).at(-1), 'rejected')
  await setup(
    '<style>#a{display:grid;grid-template-columns:1fr 1fr;width:400px;align-content:start}</style>' +
      rows,
    { layout: 'grid' },
  )
  await down()
  await move(376, 40)
  assert.equal(
    await page.locator('[data-bd-placeholder]').evaluate((el) => el.getBoundingClientRect().width),
    2,
  )
  await up()
  assert.equal(await order(), 'BAC')

  const windowed =
    '<section id="a" style="height:120px;overflow:auto;position:relative"><aside style="height:40000px"></aside></section>'
  await setup(windowed, { virtual: { count: 1000, size: 40 }, items: 'div' })
  await down()
  await move(60, 136)
  await page.waitForFunction(() => window.dnd.element('#a').scrollTop >= 200)
  await up()
  const log = await trace()
  assert.equal(log[0], 'source:0')
  assert.ok(typeof log[1] === 'string' && Number(log[1].split(':')[1]) >= 8)
  const top = await page.locator('#a').evaluate((el) => el.scrollTop)
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
  )
  assert.equal(await page.locator('#a').evaluate((el) => el.scrollTop), top)
  await setup(windowed, { virtual: { count: 1000, size: 40 }, items: 'div' })
  await page.locator('#a>div').first().focus()
  await key('Enter')
  await key('End')
  await key('Enter')
  assert.deepEqual(await trace(), ['source:0', 'drop:1000'])

  await setup('<section id="files"></section>')
  const files = async () =>
    page.evaluate(() => {
      const data = new DataTransfer()
      data.items.add(new File(['hello'], 'a.txt', { type: 'text/plain' }))
      data.items.add(new File(['x'], 'b.csv', { type: 'text/csv' }))
      return ['dragover', 'drop'].map((type) =>
        window.dnd
          .element('#files')
          .dispatchEvent(new DragEvent(type, { cancelable: true, dataTransfer: data })),
      )
    })
  assert.deepEqual(await files(), [false, false])
  assert.deepEqual(await trace(), ['a.txt'])
  await page.evaluate(() => window.dnd.destroy())
  assert.deepEqual(await files(), [true, true])

  const cdp = await page.context().newCDPSession(page)
  await setup('<section id="files"></section>')
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const) {
    await cdp.send('Input.dispatchDragEvent', {
      type,
      x: 80,
      y: 60,
      data: { items: [], files: [resolve('tests/dnd-browser/upload.txt')], dragOperationsMask: 1 },
    })
  }
  assert.deepEqual(await trace(), ['upload.txt'])
  const touch = async (
    x: number,
    y: number,
    type: 'touchStart' | 'touchMove' | 'touchEnd' = 'touchMove',
  ) => {
    await cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 1 }],
    })
  }
  await setup(rows, { touchAxis: 'y' })
  await touch(55, 40, 'touchStart')
  await touch(55, 65)
  await touch(55, 135)
  await touch(55, 135, 'touchEnd')
  assert.equal(await order(), 'BCA')
  await setup(rows, { touchAxis: 'x' })
  await touch(55, 40, 'touchStart')
  await touch(55, 62)
  await touch(55, 135)
  await touch(55, 135, 'touchEnd')
  assert.equal(await order(), 'ABC')
  for (const options of [{}, { touchHandle: '.grip' }]) {
    await setup(rows, options)
    for (const [type, y, buttons] of [
      ['mousePressed', 40, 1],
      ['mouseMoved', 60, 1],
      ['mouseMoved', 130, 1],
      ['mouseReleased', 130, 0],
    ] as const) {
      await cdp.send('Input.dispatchMouseEvent', {
        type,
        x: 60,
        y,
        button: 'left',
        buttons,
        pointerType: 'pen',
      })
    }
    assert.equal(await order(), 'BCA')
  }

  await setup(rows, { touchAxis: 'x' })
  await touch(55, 40, 'touchStart')
  await touch(55, 48)
  await touch(100, 49)
  await touch(100, 49, 'touchEnd')
  assert.deepEqual(await trace(), [])

  await setup(board, { group: 'tasks', multiple: true, copy: true })
  await down()
  await move(280, 23)
  await up()
  await page.evaluate(() => window.dnd.destroy())
  assert.equal(await page.locator('[tabindex], [style*="touch-action"]').count(), 0)
  await setup(rows, { handle: '.grip' })
  await page.evaluate(
    () =>
      (window.dnd.element('#a>div').innerHTML =
        '<span class="grip" style="display:block">A</span>'),
  )
  await down(45, 26)
  await move(50, 130)
  await up()
  assert.equal(await order(), 'BCA')
  await setup(rows)
  await page.evaluate(() => {
    window.clicked = 0
    window.addEventListener('click', () => window.clicked++)
  })
  await down()
  await move(80, 44)
  await key('Escape')
  await up()
  assert.equal(await page.evaluate(() => window.clicked), 0)
  await page.mouse.click(60, 40)
  assert.equal(await page.evaluate(() => window.clicked), 1)

  await setup(rows.replace('<div>C', '<div data-locked>C'), { multiple: true })
  await page.locator('#a>div').first().focus()
  await key('Space')
  await key('End')
  await key('Space')
  assert.equal(await order(), 'ABC')
  await setup(rows)
  await page.locator('#a>div').first().focus()
  await key('Space')
  await key('End')
  await page.locator('#a').evaluate((el) => el.setAttribute('data-locked', ''))
  await key('Space')
  assert.equal(await order(), 'ABC')
  assert.deepEqual(await trace(), ['rejected'])
  await setup(tree, { layout: 'tree' })
  await down(115, 40)
  await move(115, 175)
  await up()
  assert.equal(await order(), 'DABC')
  assert.deepEqual(await depths(), ['0', '0', '1', '2'])

  await touchHandles({ page, setup, touch, order, trace, key, down, move, up })
  await regressions({ page, rows, board, tree, setup, down, move, up, key, order, trace })
  assert.deepEqual(errors, [])
  console.log('DND OK', browser.version())
} finally {
  await browser.close()
}
