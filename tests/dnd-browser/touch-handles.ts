import assert from 'node:assert/strict'

import type { DndDriver } from '../../tools/test-dnd.ts'

type Fixture = typeof import('./main.ts')
declare const window: Window & {
  dnd: Fixture
  cardBinding: ReturnType<Fixture['draggable']>
  clearLists(): void
}

export async function touchHandles({
  page,
  setup,
  touch,
  order,
  trace,
  key,
  down,
  move,
  up,
}: DndDriver & {
  touch(x: number, y: number, type?: 'touchStart' | 'touchEnd'): Promise<void>
}) {
  const column = `<style>
    #a{height:120px;overflow:auto}
    .grip{display:block;float:right;width:40px;height:40px}
    .grip>i{display:block;height:100%}
  </style><section id="a">${[...'ABCDEF']
    .map((text) => `<div><span class="grip"><i></i></span>${text}</div>`)
    .join('')}</section>`
  const swipe = async (x: number, from: number, to: number) => {
    await touch(x, from, 'touchStart')
    await touch(x, from + Math.sign(to - from) * 7)
    await touch(x, (from + to) / 2)
    await touch(x, to)
    await touch(x, to, 'touchEnd')
  }
  const options = { touchHandle: '.grip', autoScroll: false } as const
  await setup(column, options)
  await swipe(60, 125, 30)
  assert.deepEqual(await trace(), [], 'touching row text must not activate a drag')
  assert.equal(await order(), 'ABCDEF')
  await page.waitForFunction(() => window.dnd.element('#a').scrollTop > 0)

  await setup(column, { ...options, touchHandle: ':scope > .grip' })
  await swipe(200, 40, 135)
  assert.equal(await order(), 'BCADEF')
  assert.deepEqual(await trace(), ['drop:3'])

  await down(60, 40)
  await move(60, 135)
  await up()
  assert.equal(await order(), 'CABDEF')
  await page.locator('#a>div').first().focus()
  await key('Space')
  await key('ArrowDown')
  await key('Enter')
  assert.equal(await order(), 'ACBDEF')
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), 'C')

  await setup(column, { ...options, touchAxis: 'x' })
  await swipe(200, 125, 30)
  assert.deepEqual(await trace(), [])
  await page.waitForFunction(() => window.dnd.element('#a').scrollTop > 0)

  // A grip can arrive after the card and its enclosing toolbar.
  await setup(`<div id="card" style="height:80px"><div style="height:40px"></div><footer></footer></div>
    <aside id="target" style="position:absolute;top:120px;left:20px;width:200px;height:80px"></aside>`)
  await page.evaluate(() => {
    const { draggable, dropZone, log } = window.dnd
    const card = window.dnd.element('#card')
    window.cardBinding = draggable(card, {
      touchHandle: '.grip',
      touchAxis: 'y',
      onStart: ({ input }) => log.push(input),
    })
    dropZone(window.dnd.element('#target'), { onDrop: () => log.push('drop') })
    window.dnd.element('footer', card).innerHTML =
      '<span class="grip" style="display:block;height:40px"></span>'
  })
  const state = (selector: string) =>
    page
      .locator(selector)
      .evaluateAll((els) => els.map((el) => [el.style.touchAction, el.getAttribute('tabindex')]))
  assert.deepEqual(await state('#card, .grip'), [
    ['', '0'],
    ['pan-x', null],
  ])
  await swipe(60, 75, 135)
  assert.deepEqual(await trace(), ['touch', 'drop'])
  await page.evaluate(() => window.cardBinding.update({ touchHandle: null }))
  assert.deepEqual(await state('#card, .grip'), [
    ['pan-x', '0'],
    ['', null],
  ])
  await swipe(60, 40, 135)
  assert.deepEqual(await trace(), ['touch', 'drop', 'touch', 'drop'])

  // The selectors are independent, including updates back to a shared handle.
  await page.evaluate(() => {
    window.dnd.log.length = 0
    window.cardBinding.update({ handle: '#card>div', touchHandle: '.grip' })
  })
  await swipe(60, 40, 135)
  await down(60, 75)
  await move(60, 135)
  await up()
  assert.deepEqual(await trace(), [])
  await swipe(60, 75, 135)
  await down(60, 40)
  await move(60, 135)
  await up()
  await page.locator('#card>div').focus()
  await key('Space')
  await key('Enter')
  assert.deepEqual(await trace(), ['touch', 'drop', 'mouse', 'drop', 'keyboard', 'drop'])
  await page.evaluate(() => window.cardBinding.update({ touchHandle: null }))
  assert.deepEqual(await state('#card, #card>div, .grip'), [
    ['', null],
    ['pan-x', '0'],
    ['', null],
  ])

  // Attribute changes can move the grip without replacing any child.
  await setup(column, options)
  await page.evaluate(() => {
    const row = window.dnd.element('#a>div')
    window.dnd.element('span', row).removeAttribute('class')
    window.dnd.element('i', row).classList.add('grip')
  })
  assert.deepEqual(await state('#a>div:first-child :is(span, i)'), [
    ['', null],
    ['none', null],
  ])
  await page.evaluate(() => {
    const row = window.dnd.element('#a>div')
    row.dataset.locked = 'true'
  })
  assert.deepEqual(await state('#a>div:first-child, #a>div:first-child i'), [
    ['', null],
    ['', null],
  ])

  // A shared selector with :scope is resolved against the item for all inputs.
  await setup(column, { handle: ':scope > .grip', touchHandle: null, autoScroll: false })
  await page.locator('.grip').first().focus()
  await key('Space')
  await key('ArrowDown')
  await key('Enter')
  assert.equal(await order(), 'BACDEF')
  await swipe(200, 40, 135)
  assert.equal(await order(), 'ACBDEF')
  await down(200, 40)
  await move(200, 135)
  await up()
  assert.equal(await order(), 'CBADEF')

  // Touch-only handles do not override text selection on a separate mouse target.
  await setup(
    '<section id="a"><div><span class="desk"></span><span class="grip" style="user-select:text">Title</span></div></section>',
    {
      handle: '.desk',
      touchHandle: '.grip',
    },
  )
  assert.equal(await page.locator('.grip').evaluate((el) => el.style.userSelect), 'text')

  // Receiving lists can use a different desktop handle and touch axis.
  for (const copy of [false, true, 'custom']) {
    await setup(`<article id="a"><div style="user-select:text!important;touch-action:manipulation">
      <span class="desk">Task</span>
      <span class="grip" tabindex="-1" style="user-select:all;touch-action:pan-x!important"></span>
    </div></article><article id="b"></article>`)
    const styles = (id: string) =>
      page
        .locator(`#${id} div, #${id} span`)
        .evaluateAll((nodes) =>
          nodes.map(({ style }) => [
            style.userSelect,
            style.getPropertyPriority('user-select'),
            style.touchAction,
            style.getPropertyPriority('touch-action'),
          ]),
        )
    await page.evaluate((copy) => {
      const { sortable } = window.dnd
      const options = { group: 'tasks', touchHandle: '.grip' }
      const source = sortable(window.dnd.element('#a'), {
        ...options,
        copy: Boolean(copy),
        ...(copy === 'custom'
          ? {
              clone: (el) => {
                const clone = el.cloneNode(true)
                if (!(clone instanceof HTMLElement)) throw new Error('Expected a cloned item')
                clone.dataset.key = 'new'
                return clone
              },
            }
          : {}),
      })
      const target = sortable(window.dnd.element('#b'), {
        ...options,
        handle: '.desk',
        touchAxis: 'x',
      })
      window.clearLists = () => {
        target.destroy()
        source.destroy()
      }
    }, copy)
    await page.locator('#a>div').focus()
    await key('Space')
    await key('Control+ArrowRight')
    await key('Enter')
    assert.deepEqual(await state('#b div, #b span'), [
      ['manipulation', null],
      ['', '0'],
      ['pan-y', '-1'],
    ])
    assert.deepEqual(
      await state('#a div, #a span'),
      copy
        ? [
            ['manipulation', '0'],
            ['', null],
            ['none', '-1'],
          ]
        : [],
    )
    await page.evaluate(() => window.clearLists())
    for (const id of copy ? ['a', 'b'] : ['b']) {
      assert.deepEqual(await state(`#${id} div, #${id} span`), [
        ['manipulation', null],
        ['', null],
        ['pan-x', '-1'],
      ])
      assert.deepEqual(await styles(id), [
        ['text', 'important', 'manipulation', ''],
        ['', '', '', ''],
        ['all', '', 'pan-x', 'important'],
      ])
    }
  }

  await setup(column, options)
  await page.evaluate(() => {
    const item = window.dnd.element('#a>div')
    item.setAttribute('tabindex', '00')
    item.style.userSelect = 'text'
    const grip = window.dnd.element('.grip', item)
    grip.style.setProperty('touch-action', 'none', 'important')
    grip.style.userSelect = 'all'
    grip.tabIndex = 3
    window.dnd.destroy()
  })
  assert.deepEqual(
    await page
      .locator('#a>div:first-child, #a>div:first-child .grip')
      .evaluateAll((nodes) =>
        nodes.map((el) => [
          el.getAttribute('tabindex'),
          el.style.userSelect,
          el.style.touchAction,
          el.style.getPropertyPriority('touch-action'),
        ]),
      ),
    [
      ['00', 'text', '', ''],
      ['3', 'all', 'none', 'important'],
    ],
  )

  // A positional selector can change which row accepts touch after a reorder.
  await setup('<section id="a"><div>A</div><div>B</div></section>', {
    touchHandle: '#a>div:first-child',
  })
  await page.locator('#a>div').first().focus()
  await key('Space')
  await key('End')
  await key('Space')
  assert.equal(await order(), 'BA')
  assert.deepEqual(await state('#a>div'), [
    ['none', '0'],
    ['', '0'],
  ])
}
