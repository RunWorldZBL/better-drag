import assert from 'node:assert/strict'

import type { SortableOptions } from '../../packages/dnd/src/index.ts'
import type { DndDriver } from '../../tools/test-dnd.ts'
import type { LogEntry } from './main.ts'

function measurements(entries: LogEntry[]) {
  return entries.map((entry) => {
    assert.ok(Array.isArray(entry))
    const [index, top, reads] = entry
    assert.ok(typeof index === 'number' && typeof top === 'number' && typeof reads === 'number')
    return [index, top, reads] as const
  })
}

declare const window: Window & {
  dnd: typeof import('./main.ts')
  fix(): void
  disableTarget(): void
}

export async function regressions({
  page,
  rows,
  board,
  tree,
  setup,
  down,
  move,
  up,
  key,
  order,
  trace,
}: DndDriver & { rows: string; board: string; tree: string }) {
  const failures: string[] = []
  const check = async (name: string, run: () => Promise<void>) => {
    try {
      await run()
    } catch (e) {
      failures.push(`${name} ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  const focus = () => page.locator('#a>div').first().focus()
  const lift = async () => {
    await focus()
    await key('Enter')
    await key('End')
  }
  const clean = async () =>
    assert.equal(await page.locator('[data-bd-preview], [data-bd-placeholder]').count(), 0)
  const fresh = async (html: string) => {
    await setup(html)
    await page.evaluate(() => window.dnd.destroy())
  }
  await check('controlled sorting sees only current matching direct HTML children', async () => {
    await fresh(`<section id="a">
      <svg class="row" style="display:none"></svg>
      <aside hidden><div class="row">nested</div></aside>
      <div class="row">A</div><div data-include>B</div><div class="row">C</div>
    </section>`)
    await page.evaluate(() => {
      const list = window.dnd.element('#a')
      window.dnd.sortable(list, {
        mode: 'controlled',
        items: ':scope.row:not(.excluded), [data-include]',
        autoScroll: false,
        onMove: (_, drop) => window.dnd.log.push(drop?.index ?? null),
        onDrop: (drop) => window.dnd.log.push([drop.indices[0], drop.index]),
      })
    })
    await down()
    await page.mouse.move(60, 91)
    await page.locator('#a').evaluate((list) => {
      window.dnd.element('[data-include]', list).removeAttribute('data-include')
    })
    await page.mouse.move(60, 92)
    await page.locator('#a').evaluate((list) => {
      list.prepend(window.dnd.element(':scope > :last-child', list))
      const extra = document.createElement('div')
      extra.className = 'row'
      list.append(extra)
    })
    await page.mouse.move(60, 93)
    await page.locator('#a').evaluate((list) => {
      window.dnd.element(':scope > :first-child', list).remove()
      window.dnd.element(':scope > :last-child', list).classList.add('excluded')
    })
    await page.mouse.move(60, 94)
    await up()
    assert.deepEqual(await trace(), [2, 1, 2, 1, 1, [0, 1]])
    await clean()
  })
  await check('a controlled preview near the start does not rescan distant selectors', async () => {
    await fresh(
      `<section id="a" style="height:160px;overflow:auto">${'<div data-row>A</div>'.repeat(500)}</section>`,
    )
    await page.evaluate(() => {
      const list = window.dnd.element('#a')
      let matches = 0
      for (const row of list.children) {
        row.matches = new Proxy(row.matches, {
          apply(test, element: Element, [selector]: [string]) {
            matches++
            return test.call(element, selector)
          },
        })
      }
      window.dnd.sortable(list, {
        mode: 'controlled',
        items: '[data-row]',
        autoScroll: false,
        onStart() {
          matches = 0
        },
        onMove(_, drop) {
          if (!drop) throw new Error('Expected a drop proposal')
          window.dnd.log.push([drop.index, matches])
          matches = 0
        },
      })
    })
    await down()
    await page.mouse.move(60, 90)
    await page.locator('#a').evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    await page.mouse.move(60, 175)
    await up()
    const moves = await trace()
    assert.deepEqual(
      moves.map((entry) => {
        assert.ok(Array.isArray(entry))
        return entry[0]
      }),
      [2, 500, 500],
    )
    const first = moves[0]
    assert.ok(
      Array.isArray(first) && typeof first[1] === 'number' && first[1] < 20,
      JSON.stringify(moves),
    )
    await clean()
  })
  await check('automatic drops still detect a reordered tail during async approval', async () => {
    await setup(rows, { pending: true, autoScroll: false })
    await down()
    await page.mouse.move(60, 26)
    await up()
    await page.locator('#a').evaluate((list) => {
      list.insertBefore(
        window.dnd.element(':scope > :last-child', list),
        window.dnd.element(':scope > :nth-child(2)', list),
      )
      window.dnd.resolveDrop()
    })
    assert.deepEqual(await trace(), ['stale'])
    assert.equal(await order(), 'ACB')
    await clean()
  })
  const measuredList = async () => {
    await fresh(
      `<section id="a" style="height:160px;overflow:auto">${'<div>A</div>'.repeat(500)}</section>`,
    )
    await page.evaluate(() => {
      const list = window.dnd.element('#a')
      let reads = 0
      for (const item of list.children) {
        const measure = item.getBoundingClientRect.bind(item)
        item.getBoundingClientRect = () => {
          reads++
          return measure()
        }
      }
      window.dnd.sortable(list, {
        autoScroll: false,
        onMove(_, drop) {
          if (!drop) throw new Error('Expected a drop proposal')
          const line = window.dnd.element('[data-bd-placeholder]')
          window.dnd.log.push([drop.index, line.getBoundingClientRect().top, reads])
          reads = 0
        },
        onDrop: ({ index }) => window.dnd.log.push(index),
      })
    })
  }
  await check('nearby gaps use current geometry without measuring the entire list', async () => {
    await measuredList()
    await down()
    await page.mouse.move(60, 90)
    await page.locator('#a').evaluate((list) => {
      window.dnd.element(':scope > :nth-child(2)', list).style.height = '80px'
    })
    await page.mouse.move(60, 91)
    await page.locator('#a').evaluate((list) => {
      list.scrollTop = 120
      list.style.transformOrigin = 'top left'
      list.style.transform = 'scale(0.5)'
    })
    await page.mouse.move(60, 72)
    await up()
    const entries = await trace()
    assert.equal(entries.pop(), 5)
    const moves = measurements(entries)
    assert.deepEqual(
      moves.map(([index, top]) => [index, top]),
      [
        [2, 100],
        [1, 60],
        [5, 80],
        [5, 80],
      ],
    )
    assert.ok(
      moves.every(([, , reads]) => reads < 20),
      JSON.stringify(moves),
    )
    await clean()
  })
  await check('keyboard jumps measure the revealed gap without scanning every row', async () => {
    await measuredList()
    await lift()
    await key('Home')
    await key('Escape')
    const moves = measurements(await trace())
    assert.deepEqual(
      moves.map(([index, top]) => [index, top]),
      [
        [0, 20],
        [500, 180],
        [0, 20],
      ],
    )
    assert.ok(
      moves.every(([, , reads]) => reads < 20),
      JSON.stringify(moves),
    )
    await clean()
  })
  await check(
    'stable default marker and fresh custom insert and placeholder on every move',
    async () => {
      await fresh(board)
      await page.evaluate(() => {
        const { sortable, log } = window.dnd
        let first: HTMLElement | undefined
        sortable(window.dnd.element('#a'), {
          group: 'board',
          autoScroll: false,
          onMove(_, drop) {
            if (!drop) throw new Error('Expected a drop proposal')
            const line = window.dnd.element('[data-bd-placeholder]')
            first ??= line
            log.push([drop.index, line === first, line.getBoundingClientRect().top])
          },
        })
        sortable(window.dnd.element('#b'), {
          group: 'board',
          insert(_, rects) {
            log.push(rects.map((r) => r.height))
            return rects.length
          },
          placeholder(drop) {
            log.push([
              'custom',
              drop.index,
              document.querySelector('[data-bd-placeholder]') === null,
            ])
            return document.createElement('hr')
          },
        })
      })
      await down()
      await page.mouse.move(60, 95)
      await page.mouse.move(60, 96)
      await page.locator('#a').evaluate((el) => {
        window.dnd.element(':scope > :nth-child(2)', el).style.height = '48px'
      })
      await page.mouse.move(60, 97)
      await page.mouse.move(280, 25)
      await page.locator('#b').evaluate((el) => {
        const row = document.createElement('div')
        row.textContent = 'E'
        row.style.height = '30px'
        el.prepend(row)
      })
      await page.mouse.move(280, 26)
      await up()
      assert.deepEqual(await trace(), [
        [2, true, 100],
        [2, true, 100],
        [2, true, 108],
        [40],
        ['custom', 1, true],
        [1, false, 60],
        [30, 40],
        ['custom', 2, true],
        [2, false, 90],
        [30, 40],
        ['custom', 2, true],
        [2, false, 90],
      ])
      assert.equal(await order('b'), 'EDA')
      await clean()
    },
  )
  await check('host transitions cannot leave the visible marker at a previous gap', async () => {
    await fresh(`<style>[data-bd-placeholder]{transition:top 1s}</style>${rows}`)
    await page.evaluate(() => {
      const { sortable, log } = window.dnd
      sortable(window.dnd.element('#a'), {
        autoScroll: false,
        onMove(_, drop) {
          if (!drop) throw new Error('Expected a drop proposal')
          const line = window.dnd.element('[data-bd-placeholder]')
          log.push([
            drop.index,
            line.getBoundingClientRect().top,
            getComputedStyle(line).transitionDuration,
          ])
        },
      })
    })
    await down()
    await page.mouse.move(60, 62)
    await page.mouse.move(60, 120)
    await up()
    assert.deepEqual(await trace(), [
      [1, 60, '1s'],
      [3, 140, '1s'],
      [3, 140, '1s'],
    ])
    assert.equal(await order(), 'BCA')
    await clean()
  })
  for (const via of ['pointer', 'keyboard'])
    await check(`marker follows the index accepted for ${via} input`, async () => {
      await fresh('<section id="a"><div>A</div><div>B</div><div>C</div><div>D</div></section>')
      await page.evaluate(() => {
        const { sortable, log } = window.dnd
        sortable(window.dnd.element('#a'), {
          autoScroll: false,
          accept(drop) {
            drop.index = 3
            return true
          },
          onMove(_, drop) {
            if (!drop) throw new Error('Expected a drop proposal')
            const line = window.dnd.element('[data-bd-placeholder]')
            log.push([drop.index, line.getBoundingClientRect().top])
          },
          onDrop: (drop) => log.push(drop.index),
        })
      })
      if (via === 'pointer') {
        await down()
        await page.mouse.move(60, 62)
        await up()
      } else {
        await focus()
        await key('Enter')
        await key('Enter')
      }
      assert.deepEqual(await trace(), via === 'pointer' ? [[3, 140], [3, 140], 3] : [[3, 140], 3])
      assert.equal(await order(), 'BCAD')
      await clean()
    })
  const redirectedTree = async (index: number) => {
    await fresh(
      '<section id="a"><div data-depth="0">A</div><div data-depth="1">B</div><div data-depth="0">C</div></section>',
    )
    await page.evaluate((index) => {
      const { sortable, log } = window.dnd
      sortable(window.dnd.element('#a'), {
        layout: 'tree',
        accept(drop) {
          drop.index = index
          return true
        },
        onMove(_, drop) {
          log.push(
            drop
              ? [
                  drop.index,
                  drop.depth,
                  window.dnd.element('[data-bd-placeholder]').getBoundingClientRect().left,
                ]
              : null,
          )
        },
        onDrop: (drop) => log.push([drop.index, drop.depth]),
        onCancel: (event) => log.push(event.reason),
      })
    }, index)
  }
  await check(
    'redirecting an indented tree item to the first gap restores root depth',
    async () => {
      await redirectedTree(0)
      await page.locator('#a>div').last().focus()
      await key('Enter')
      await key('ArrowRight')
      await key('Enter')
      assert.deepEqual(await trace(), [
        [0, 0, 20],
        [0, 0, 20],
        [0, 0],
      ])
      assert.equal(await order(), 'CAB')
      assert.deepEqual(
        await page.locator('#a>div').evaluateAll((rows) => rows.map((row) => row.dataset.depth)),
        ['0', '0', '1'],
      )
      await clean()
    },
  )
  for (const index of [1, -1, 1.5, 4])
    await check(
      `reject a redirected gap inside the moving branch or outside the tree: ${index}`,
      async () => {
        await redirectedTree(index)
        await down()
        await page.mouse.move(60, 130)
        await up()
        assert.deepEqual(await trace(), [null, null, 'rejected'])
        assert.equal(await order(), 'ABC')
        await clean()
      },
    )
  for (const hook of ['count', 'index', 'selected', 'canDrag']) {
    await check(`throwing ${hook} releases the document`, async () => {
      await fresh(rows)
      await page.evaluate((hook) => {
        const a = window.dnd.element('#a')
        const fail = () => {
          throw new Error(`fault:${hook}`)
        }
        let armed = false
        const options: SortableOptions = {
          selected: hook === 'selected' ? fail : () => true,
          canDrag: (row) =>
            hook === 'canDrag' && armed && row.textContent === 'B' ? fail() : true,
          onCancel: (e) =>
            window.dnd.log.push(
              `${e.reason}:${e.error instanceof Error ? e.error.message : String(e.error)}`,
            ),
        }
        if (hook === 'count' || hook === 'index')
          options.virtual = {
            count: hook === 'count' ? fail : 3,
            index: hook === 'index' ? fail : (row) => Array.from(a.children).indexOf(row),
            size: 40,
          }
        window.dnd.sortable(a, options)
        armed = true
        const other = a.cloneNode(true)
        if (!(other instanceof HTMLElement)) throw new Error('Expected a cloned list')
        other.id = 'other'
        document.body.append(other)
        window.dnd.sortable(other)
      }, hook)
      await focus()
      await key('Space')
      await page.locator('#other>div').first().focus()
      await key('Space')
      await key('End')
      await key('Enter')
      assert.equal(await order('other'), 'BCA')
      assert.deepEqual(await trace(), [`error:fault:${hook}`])
      await clean()
    })
  }
  for (const cross of [false, true])
    await check(`stale tree structure ${cross}`, async () => {
      await setup(tree + (cross ? '<section id="b"><div>X</div></section>' : ''), {
        layout: 'tree',
        pending: true,
        group: 'tree',
      })
      await focus()
      await key('Enter')
      if (cross) await key('Control+ArrowRight')
      await key('End')
      await key('Enter')
      await page.evaluate(() => {
        window.dnd.element('#a>div:nth-child(2)').dataset.depth = '0'
        window.dnd.element('#a>div:nth-child(3)').dataset.depth = '1'
        window.dnd.resolveDrop()
      })
      assert.equal(await order(), 'ABCD')
      if (cross) assert.equal(await order('b'), 'X')
      assert.deepEqual(await trace(), ['stale'])
      await clean()
    })
  for (const via of ['keyboard', 'pointer'])
    for (const accepted of ['copy', 'move', 'none']) {
      await check(`modifier on ${via} release ${accepted}`, async () => {
        await fresh(board)
        await page.evaluate((accepted) => {
          const { sortable, log } = window.dnd
          sortable(window.dnd.element('#a'), {
            group: 'cards',
            selected: (item) => item.textContent !== 'B',
            copy: (e) => e.altKey,
            onCancel: (e) => log.push(e.reason),
          })
          sortable(window.dnd.element('#b'), {
            group: 'cards',
            accept: (e) => e.copy === (accepted === 'copy'),
            onDrop: (e) => log.push(e.copy ? 'copy' : 'move'),
          })
        }, accepted)
        if (accepted === 'move') await page.keyboard.down('Alt')
        if (via === 'keyboard') {
          await focus()
          await key('Enter')
          await key('Control+ArrowRight')
          await key('End')
        } else {
          await down()
          await move(280, 100)
        }
        if (accepted === 'move') await page.keyboard.up('Alt')
        else await page.keyboard.down('Alt')
        if (via === 'keyboard') await key('Enter')
        else await up()
        await page.keyboard.up('Alt')
        assert.deepEqual(await trace(), [accepted === 'none' ? 'rejected' : accepted])
        assert.equal(await order(), accepted === 'move' ? 'B' : 'ABC')
        assert.equal(await order('b'), accepted === 'none' ? 'D' : 'DAC')
        await clean()
      })
    }
  await check('recheck multi-selection source guards on final key', async () => {
    await setup(rows, { multiple: true })
    await lift()
    await page
      .locator('#a>div')
      .last()
      .evaluate((el) => el.setAttribute('data-locked', ''))
    await key('Enter')
    assert.deepEqual(await trace(), ['rejected'])
    assert.equal(await order(), 'ABC')
  })

  for (const hook of ['preview', 'placeholder', 'clone'])
    await check(`abort inside ${hook}`, async () => {
      await fresh(rows)
      await page.evaluate((hook) => {
        const { log, sortable } = window.dnd
        const binding = sortable(window.dnd.element('#a'), {
          copy: true,
          [hook]() {
            binding.cancel()
            return document.createElement('div')
          },
          onStart: () => log.push('start'),
          onCancel: (e) => log.push(e.reason),
          onEnd: () => log.push('end'),
        })
      }, hook)
      await down()
      await move(60, 135)
      await up()
      assert.deepEqual(await trace(), ['start', 'cancel'].slice(hook === 'preview' ? 1 : 0))
      assert.equal(await page.locator('#a>div').count(), 3)
      await clean()
    })
  await check('custom copy preserves tree descendants', async () => {
    await fresh(tree)
    await page.evaluate(() => {
      window.dnd.sortable(window.dnd.element('#a'), {
        layout: 'tree',
        copy: (e) => e.altKey,
        clone: (item) => {
          const el = document.createElement('div')
          el.textContent = item.textContent
          return el
        },
      })
    })
    await lift()
    await key('Alt+Enter')
    assert.equal(await order(), 'ABCDABC')
    assert.deepEqual(
      await page.locator('#a>div').evaluateAll((items) => items.map((row) => row.dataset.depth)),
      ['0', '1', '2', '0', '0', '1', '2'],
    )
  })
  await check('pending tree target changes only level', async () => {
    await setup(
      `${rows}<section id="b"><div data-depth="0">D</div><div data-depth="1">E</div></section>`,
      { layout: 'tree', group: 'tree', pending: true },
    )
    await down()
    await move(260, 125)
    await up()
    await page.evaluate(() => {
      window.dnd.element('#b>div:last-child').dataset.depth = '0'
      window.dnd.resolveDrop()
    })
    assert.deepEqual(await trace(), ['stale'])
    assert.equal(await order(), 'ABC')
    assert.equal(await order('b'), 'DE')
  })
  await check('file drop filter exception or child drop clears the active state', async () => {
    await fresh('<section id="files"><span></span></section>')
    const result = await page.evaluate(() => {
      const { fileDrop, log } = window.dnd
      const host = window.dnd.element('#files')
      const child = window.dnd.element(':scope > :first-child', host)
      const files = new DataTransfer()
      files.items.add(new File(['abc'], 'a.txt', { type: 'text/plain' }))
      const fire = (el: HTMLElement, type: string) =>
        el.dispatchEvent(
          new DragEvent(type, { dataTransfer: files, cancelable: true, bubbles: true }),
        )
      const active = (flag: boolean) => log.push(flag ? 'active' : 'inactive')
      fileDrop(host, {
        onFiles: () => log.push('parent'),
        onActive: active,
        accept() {
          throw new Error('test-filter-error')
        },
      })
      window.addEventListener(
        'error',
        (e) => {
          if (e.message.includes('test-filter-error')) e.preventDefault()
        },
        { once: true },
      )
      fire(host, 'dragover')
      fire(host, 'drop')
      const first = [...log]
      fileDrop(child, { onFiles: () => log.push('child') })
      fire(host, 'dragover')
      fire(child, 'drop')
      return [first, log]
    })
    assert.deepEqual(result, [
      ['active', 'inactive'],
      ['active', 'inactive', 'active', 'child', 'inactive'],
    ])
  })
  await check('virtual indices stay unique and within the current source count', async () => {
    await fresh(board)
    await page.evaluate(() => {
      const { sortable, log } = window.dnd
      const a = window.dnd.element('#a')
      a.dataset.count = '4'
      const source = sortable(a, {
        group: 'virtual',
        selected: () => true,
        virtual: { count: () => Number(a.dataset.count), index: () => 0, size: 40 },
        onCancel: ({ reason }) => log.push(reason),
      })
      sortable(window.dnd.element('#b'), { group: 'virtual', onDrop: () => log.push('drop') })
      window.fix = () =>
        source.update({
          virtual: {
            count: () => Number(a.dataset.count),
            index: (item) => Array.from(a.children).indexOf(item),
            size: 40,
          },
        })
    })
    await focus()
    await key('Enter')
    await key('Control+ArrowRight')
    await key('End')
    await key('Enter')
    assert.deepEqual(await trace(), [])
    await page.evaluate(() => window.fix())
    await focus()
    await key('Enter')
    await key('Control+ArrowRight')
    await key('End')
    await page.locator('#a').evaluate((a) => (a.dataset.count = '1'))
    await key('Enter')
    assert.deepEqual(await trace(), ['stale'])
  })
  await check('release-only keyboard acceptance tracks the pending target', async () => {
    await fresh(board)
    await page.evaluate(() => {
      const { sortable, log } = window.dnd
      sortable(window.dnd.element('#a'), {
        group: 'copy',
        copy: (e) => e.altKey,
        onCancel: (e) => log.push(e.reason),
      })
      const target = sortable(window.dnd.element('#b'), {
        group: 'copy',
        accept: (e) => e.copy,
        onDrop: () => new Promise(() => {}),
      })
      window.disableTarget = target.disable
    })
    await focus()
    await key('Enter')
    await key('Control+ArrowRight')
    await key('Alt+Enter')
    await page.evaluate(() => window.disableTarget())
    assert.deepEqual(await trace(), ['disabled'])
    await clean()
  })
  await check('malformed or partial source trees cannot export an incomplete branch', async () => {
    for (const validDepths of [false, true]) {
      await fresh(board)
      await page.evaluate((validDepths) => {
        const { sortable, log } = window.dnd
        const a = window.dnd.element('#a')
        window.dnd.element(':scope > :nth-child(2)', a).dataset.depth = validDepths ? '1' : '3'
        sortable(a, {
          layout: 'tree',
          group: 'tree',
          ...(validDepths
            ? {
                virtual: {
                  count: 8,
                  index: (item) => Array.from(a.children).indexOf(item),
                  size: 40,
                },
              }
            : {}),
        })
        sortable(window.dnd.element('#b'), {
          group: 'tree',
          layout: 'tree',
          onDrop: () => log.push('drop'),
        })
      }, validDepths)
      await focus()
      await key('Enter')
      await key('Control+ArrowRight')
      await key('Enter')
      assert.deepEqual(await trace(), [])
      assert.equal(await order(), 'ABC')
    }
  })
  assert.deepEqual(failures, [])
}
