import assert from 'node:assert/strict'
import type { CDPSession, Page } from 'playwright-core'
import type { GestureOptions } from '../../packages/gestures/src/index.ts'
import type { GestureWindow } from './app.ts'

type PositionTrace = [string, number][]
declare const window: GestureWindow & {
  finishInterrupt(): string[]
  exerciseRetention(n: number): void
  finishRetention(): void
  finishCapture(): PositionTrace
  releaseForwarded(): void
  endForwarded(): string[]
}

export async function verifyReentry(page: Page) {
  // B was bound before A's release. Its next press may reuse A's pointer ID.
  for (const type of ['up', 'cancel']) {
    for (const restart of [false, true]) {
      const actual = await page.evaluate(
        ({ type, restart }) => {
          const { gestures, send } = window
          const a = document.createElement('div')
          const b = document.createElement('div')
          const trace: PositionTrace = []
          const first = gestures(a, {
            recognizers: ['multi'],
            onGesture(e) {
              if (e.phase === 'start') return
              if (restart) second.cancel('replace')
              send(b, 'down', 100)
            },
          })
          const second = gestures(b, {
            recognizers: ['multi'],
            onGesture(e) {
              trace.push([e.reason ?? e.phase, e.center.x])
            },
          })
          send(a, 'down', 10)
          if (restart) send(b, 'down', 11)
          send(document.body, type, 20)
          const atReturn = trace.slice()
          send(document.body, 'move', 120)
          send(document.body, 'up', 130)
          first.destroy()
          second.destroy()
          return { atReturn, trace }
        },
        { type, restart },
      )
      const before = restart
        ? [
            ['start', 11],
            ['replace', 11],
          ]
        : []
      const atReturn = [...before, ['start', 100]]
      assert.deepEqual(
        actual,
        { atReturn, trace: [...atReturn, ['update', 120], ['end', 130]] },
        type,
      )
    }
  }
}

export async function verifyInterrupts(page: Page) {
  for (const reason of ['escape', 'blur', 'pagehide', 'hidden']) {
    const result = await page.evaluate((reason) => {
      const { gestures, send } = window
      const trace: (string | undefined)[] = []
      const a = document.createElement('main')
      const b = document.createElement('section')
      const first = gestures(a, {
        recognizers: ['multi'],
        onGesture(e) {
          if (e.phase === 'cancel') {
            trace.push(e.reason)
            second.cancel('replace')
            send(b, 'down', 100)
          }
        },
      })
      const second = gestures(b, {
        recognizers: ['multi'],
        onGesture(e) {
          trace.push(e.reason ?? e.phase)
        },
      })
      send(a, 'down', 0)
      send(b, 'down', 10)
      if (reason === 'escape') window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
      else if (reason === 'hidden') {
        Object.defineProperty(document, 'hidden', { value: true, configurable: true })
        try {
          document.dispatchEvent(new Event('visibilitychange'))
        } finally {
          Reflect.deleteProperty(document, 'hidden')
        }
      } else window.dispatchEvent(new Event(reason))
      send(document.body, 'up', 130)
      first.destroy()
      second.destroy()
      return trace
    }, reason)
    assert.deepEqual(result, ['start', reason, 'replace', 'start', 'end'], reason)
  }
}

// The same element can be reused by another binding while capture is being lost.
export async function verifyCaptureLoss(page: Page) {
  const trace = await page.evaluate(() => {
    const { gestures, send } = window
    const pad = document.createElement('div')
    const calls: (string | undefined)[] = []
    const a = gestures(pad, {
      recognizers: ['multi'],
      accept: (e) => e.clientX < 50,
      onGesture: (e) => {
        if (e.phase === 'cancel') {
          calls.push(e.reason)
          send(pad, 'down', 100)
        }
      },
    })
    const b = gestures(pad, {
      recognizers: ['multi'],
      accept: (e) => e.clientX >= 50,
      onGesture: (e) => calls.push(e.reason ?? e.phase),
    })
    send(pad, 'down', 10)
    pad.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 501, bubbles: true }))
    send(document.body, 'up', 120)
    a.destroy()
    b.destroy()
    return calls
  })
  assert.deepEqual(trace, ['lostcapture', 'start', 'end'])
}

export async function verifyOverlap(page: Page) {
  for (const mode of ['independent', 'shared', 'capture', 'double']) {
    const actual = await page.evaluate(async (mode) => {
      const { gestures, send } = window
      const a = document.createElement('div')
      const b = mode === 'capture' ? a : document.createElement('div')
      const calls: [number, string, string][] = []
      const first = gestures(a, {
        accept: (e) => e.pointerId === 1,
        recognizers: ['multi'],
        onGesture(e) {
          if (e.phase === 'cancel') send(b, 'down', 100, 3)
        },
      })
      const rules: GestureOptions =
        mode === 'double'
          ? { mode: 'exclusive', recognizers: [{ name: 'doubleTap', interval: 60 }, 'tap'] }
          : { recognizers: [mode === 'independent' ? 'multi' : 'pan'] }
      const second = gestures(b, {
        ...rules,
        onGesture(e) {
          calls.push([e.id, e.reason ?? e.phase, e.name])
        },
      })
      send(a, 'down', 10, 1)
      if (mode === 'shared' || mode === 'capture') {
        if (mode === 'shared') send(b, 'down', 0, 1)
        send(document.body, 'move', 40, 1)
        if (mode === 'capture')
          a.dispatchEvent(new PointerEvent('lostpointercapture', { pointerId: 1, bubbles: true }))
        else send(document.body, 'cancel', 40, 1)
      } else {
        send(b, 'down', 100, 2)
        if (mode === 'double') send(document.body, 'up', 100, 2)
        window.dispatchEvent(new Event('blur'))
      }
      if (mode !== 'double') send(document.body, 'move', 130, 3)
      send(document.body, 'up', mode === 'double' ? 100 : 150, 3)
      if (mode === 'double') await new Promise((r) => setTimeout(r, 115))
      first.destroy()
      second.destroy()
      return calls
    }, mode)
    if (mode === 'double') assert.deepEqual(actual, [[3, 'end', 'tap']])
    else if (mode === 'independent')
      assert.deepEqual(actual, [
        [2, 'start', 'multi'],
        [3, 'start', 'multi'],
        [2, 'blur', 'multi'],
        [3, 'update', 'multi'],
        [3, 'end', 'multi'],
      ])
    else
      assert.deepEqual(actual, [
        [1, 'start', 'pan'],
        [1, mode === 'capture' ? 'lostcapture' : 'pointercancel', 'pan'],
        [3, 'start', 'pan'],
        [3, 'end', 'pan'],
      ])
  }
}

export async function verifyWindowSnapshot(page: Page) {
  // An earlier window listener starts eight already-bound gestures before the
  // library first sees blur. All eight must receive that same interruption.
  const trace = await page.evaluate(() => {
    const { send, gestures } = window
    const b = document.createElement('div')
    const calls: [number, string][] = []
    window.addEventListener('blur', () => send(b, 'down', 30), { once: true })
    const bindings = Array.from({ length: 8 }, (_, i) =>
      gestures(b, {
        recognizers: ['multi'],
        onGesture(e) {
          if (e.phase !== 'start') calls.push([i, e.reason ?? e.phase])
        },
      }),
    )
    window.dispatchEvent(new Event('blur'))
    send(document.body, 'up', 40)
    for (const b of bindings) b.destroy()
    return calls
  })
  assert.deepEqual(
    trace,
    Array.from({ length: 8 }, (_, i) => [i, 'blur']),
  )
}

export async function verifyInterruptOrder(page: Page) {
  // Real Escape checkpoints microtasks between the parent's and child's listeners.
  await page.evaluate(() => {
    const { gestures } = window
    const a = document.createElement('div')
    const b = document.createElement('div')
    a.style.cssText = 'position:fixed;inset:0;z-index:1000'
    b.style.height = '100%'
    document.body.append(a)
    a.append(b)
    const trace: string[] = []
    const first = gestures(a, {
      recognizers: ['multi'],
      onGesture: (e) => {
        if (e.phase !== 'cancel') return
        trace.push(`parent ${e.reason}`)
        queueMicrotask(() => second.destroy())
      },
    })
    const second = gestures(b, {
      recognizers: ['multi'],
      onGesture: (e) => {
        if (e.phase !== 'start') trace.push(`child ${e.reason ?? e.phase}`)
      },
    })
    window.finishInterrupt = () => {
      first.destroy()
      second.destroy()
      a.remove()
      return trace
    }
  })
  await page.mouse.move(50, 50)
  await page.mouse.down()
  await page.keyboard.press('Escape')
  await page.mouse.up()
  assert.deepEqual(await page.evaluate(() => window.finishInterrupt()), [
    'parent escape',
    'child destroyed',
  ])
}

// Both elements have an old press. B is pressed again by A's end callback
// before the browser reaches B's old pointerup listener.
export async function verifyIdReuse(page: Page) {
  const trace = await page.evaluate(() => {
    const { gestures, send } = window
    const calls: PositionTrace = []
    const a = document.createElement('div')
    const b = document.createElement('div')
    const one = gestures(a, {
      recognizers: ['multi'],
      onGesture(e) {
        if (e.phase === 'end') send(b, 'down', 100)
      },
    })
    const two = gestures(b, {
      recognizers: ['multi'],
      onGesture: (e) => calls.push([e.phase, e.center.x]),
    })
    send(a, 'down', 10)
    send(b, 'down', 15)
    send(b, 'down', 16)
    send(document.body, 'up', 20)
    send(document.body, 'move', 120)
    send(document.body, 'up', 130)
    one.destroy()
    two.destroy()
    return calls
  })
  assert.deepEqual(trace, [
    ['start', 15],
    ['start', 100],
    ['end', 20],
    ['update', 120],
    ['end', 130],
  ])
}

// A second event can itself be stopped or affect just one independent stream.
// Neither case may shield the other streams from a still-pending outer blur.
export async function verifyNestedInterrupts(page: Page) {
  for (const which of ['stop', 'partial', 'throwCancel', 'throwDestroy']) {
    const trace = await page.evaluate((which) => {
      const { gestures, send } = window
      const calls: ([number, string] | string)[] = []
      const a = document.createElement('div')
      const b = document.createElement('div')
      document.body.append(a, b)
      const one = gestures(a, {
        recognizers: ['multi'],
        onGesture(e) {
          if (e.phase !== 'cancel') return
          if (which === 'stop') {
            b.addEventListener('keydown', (e) => e.stopPropagation(), { once: true })
            b.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
          } else if (which === 'partial') send(document.body, 'cancel', 20, 2)
          else {
            send(b, 'down', 30, 3)
            try {
              if (which === 'throwDestroy') two.destroy()
              else two.cancel('manual')
            } catch (err) {
              if (!(err instanceof Error)) throw err
              calls.push(err.message)
            }
          }
        },
      })
      const two = gestures(b, {
        recognizers: ['multi'],
        onGesture(e) {
          if (e.phase === 'start') return
          calls.push([e.id, e.reason ?? e.phase])
          if (e.id === 2 && which.startsWith('throw')) throw Error('callback')
        },
      })
      send(a, 'down', 10, 1)
      send(b, 'down', 20, 2)
      if (which === 'partial') send(b, 'down', 30, 3)
      window.dispatchEvent(new Event('blur'))
      for (const id of [2, 3]) {
        send(document.body, 'move', 35, id)
        send(document.body, 'up', 40, id)
      }
      one.destroy()
      two.destroy()
      a.remove()
      b.remove()
      return calls
    }, which)
    if (which === 'stop') assert.deepEqual(trace, [[2, 'blur']])
    else if (which === 'partial')
      assert.deepEqual(trace, [
        [2, 'pointercancel'],
        [3, 'blur'],
      ])
    else {
      const reason = which === 'throwDestroy' ? 'destroyed' : 'manual'
      assert.deepEqual(trace, [[2, reason], [3, reason], 'callback'])
    }
  }
}

// A host can retain input events for its own debugging. Those events target
// document.body, so they must not pin the detached elements we pressed.
export async function verifyRetainedEvents(page: Page, cdp: CDPSession) {
  await page.evaluate(() => {
    const { gestures } = window
    const kept: PointerEvent[] = []
    const idle = gestures(document.createElement('div'))
    window.exerciseRetention = (n) => {
      for (let i = 0; i < n; i++) {
        const el = document.createElement('article')
        const b = gestures(el, { recognizers: ['multi'] })
        const pointer = (type: string, x: number) =>
          new PointerEvent(type, { pointerType: 'touch', pointerId: 9, clientX: x, bubbles: true })
        el.dispatchEvent(pointer('pointerdown', 10))
        const move = pointer('pointermove', 30)
        document.body.dispatchEvent(move)
        kept.push(move)
        document.body.dispatchEvent(pointer('pointerup', 30))
        b.destroy()
      }
    }
    window.exerciseRetention(10)
    window.finishRetention = () => {
      idle.destroy()
      kept.length = 0
      Reflect.deleteProperty(window, 'exerciseRetention')
      Reflect.deleteProperty(window, 'finishRetention')
    }
  })
  const sample = async () => {
    await cdp.send('HeapProfiler.collectGarbage')
    return cdp.send('Memory.getDOMCounters')
  }
  const before = await sample()
  await page.evaluate(() => window.exerciseRetention(500))
  const after = await sample()
  await page.evaluate(() => window.finishRetention())
  assert.ok(after.nodes <= before.nodes + 1, JSON.stringify({ before, after }))
  assert.ok(after.jsEventListeners <= before.jsEventListeners)
}

export async function verifyImmediateRelease(page: Page) {
  for (const cause of ['up', 'cancel', 'blur', 'loss'] as const) {
    const trace = await page.evaluate((cause) => {
      const { gestures, send } = window
      const a = document.createElement('div')
      const b = cause === 'loss' ? a : document.createElement('div')
      const calls: PositionTrace = []
      let restarted = false
      const one = gestures(a, {
        recognizers: ['multi'],
        accept: () => !restarted,
        onGesture(e) {
          if (e.phase === 'start' || restarted) return
          restarted = true
          send(b, 'down', 100)
          send(document.body, 'move', 120)
          send(document.body, 'up', 130)
        },
      })
      const two = gestures(b, {
        recognizers: ['multi'],
        onGesture: (e) => calls.push([e.reason ?? e.phase, e.center.x]),
      })
      if (a !== b) send(a, 'down', 10)
      send(b, 'down', 15)
      if (cause === 'blur') window.dispatchEvent(new Event('blur'))
      else if (cause === 'loss')
        b.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true, pointerId: 501 }))
      else send(document.body, cause, 20)
      send(document.body, 'move', 150)
      send(document.body, 'up', 160)
      one.destroy()
      two.destroy()
      return calls
    }, cause)
    const done = {
      up: ['end', 20],
      cancel: ['pointercancel', 15],
      blur: ['blur', 15],
      loss: ['lostcapture', 15],
    }
    assert.deepEqual(
      trace,
      [['start', 15], ['start', 100], ['update', 120], ['end', 130], done[cause]],
      cause,
    )
  }
}

export async function verifyUnrelatedContact(page: Page) {
  for (const cause of ['cancel', 'up', 'loss']) {
    const calls = await page.evaluate((cause) => {
      const { gestures, send } = window
      const el = document.createElement('div')
      const calls: PositionTrace = []
      const one = gestures(el, {
        accept: (e) => e.pointerId === 1,
        recognizers: ['multi'],
        onGesture: (e) => {
          if (e.phase !== 'start') send(el, 'down', 100, 2)
        },
      })
      const two = gestures(el, {
        recognizers: ['multi'],
        onGesture: (e) => {
          if (e.id === 2) calls.push([e.reason ?? e.phase, e.center.x])
        },
      })
      send(el, 'down', 15, 1)
      send(el, 'down', 25, 2)
      if (cause === 'loss')
        el.dispatchEvent(new PointerEvent('lostpointercapture', { bubbles: true, pointerId: 1 }))
      else send(document.body, cause, 20, 1)
      send(document.body, 'move', 150, 2)
      send(document.body, 'up', 160, 2)
      one.destroy()
      two.destroy()
      return calls
    }, cause)
    assert.deepEqual(
      calls,
      [
        ['start', 25],
        ['update', 150],
        ['end', 160],
      ],
      cause,
    )
  }
}

export async function verifyNativeRelease(page: Page) {
  // The browser automatically reports loss of the old hardware capture after
  // pointerup. That notification must not cancel a script's replacement press.
  await page.evaluate(() => {
    const { gestures } = window
    const outer = document.createElement('div')
    const inner = document.createElement('section')
    outer.style.cssText = 'position:fixed;inset:0;z-index:1000'
    inner.style.height = '100%'
    outer.append(inner)
    document.body.append(outer)
    const calls: PositionTrace = []
    let id: number
    const send = (type: string, x: number) =>
      inner.dispatchEvent(
        new PointerEvent(`pointer${type}`, {
          bubbles: true,
          pointerId: id,
          pointerType: 'mouse',
          clientX: x,
        }),
      )
    const first = gestures(outer, {
      accept: (e) => e.isTrusted,
      recognizers: ['multi'],
      onGesture(e) {
        if (e.phase === 'end') {
          id = e.id
          send('down', 100)
        }
      },
    })
    const second = gestures(inner, {
      recognizers: ['multi'],
      onGesture: (e) => calls.push([e.reason ?? e.phase, e.center.x]),
    })
    window.finishCapture = () => {
      send('move', 120)
      send('up', 130)
      first.destroy()
      second.destroy()
      outer.remove()
      return calls
    }
  })
  await page.mouse.move(10, 10)
  await page.mouse.down()
  await page.mouse.move(20, 20)
  await page.mouse.up()
  const entries = await page.evaluate(() => window.finishCapture())
  assert.deepEqual(entries, [
    ['start', 10],
    ['update', 20],
    ['start', 100],
    ['end', 20],
    ['update', 120],
    ['end', 130],
  ])
}

// A forwarded press can acquire an actual capture. Its own hardware loss must
// remain actionable even though the original press was created in JavaScript.
export async function verifyForwardedCapture(page: Page) {
  await page.evaluate(() => {
    const { gestures } = window
    const a = document.createElement('div')
    const b = document.createElement('div')
    a.style.cssText = 'position:fixed;inset:0;z-index:1000'
    document.body.append(a, b)
    const trace: string[] = []
    let id: number
    a.addEventListener('pointerdown', (e) => {
      id = e.pointerId
      b.dispatchEvent(
        new PointerEvent('pointerdown', {
          pointerId: id,
          pointerType: e.pointerType,
          clientX: e.clientX,
          bubbles: true,
        }),
      )
    })
    const handle = gestures(b, {
      recognizers: ['multi'],
      onGesture: (e) => trace.push(e.reason ?? e.phase),
    })
    window.releaseForwarded = () => b.releasePointerCapture(id)
    window.endForwarded = () => {
      handle.destroy()
      a.remove()
      b.remove()
      return trace
    }
  })
  await page.mouse.move(10, 10)
  await page.mouse.down()
  await page.mouse.move(20, 20)
  await page.evaluate(() => window.releaseForwarded())
  await page.mouse.move(30, 30)
  await page.mouse.up()
  assert.deepEqual(await page.evaluate(() => window.endForwarded()), [
    'start',
    'update',
    'lostcapture',
  ])
}

export async function verifyStoppedRelease(page: Page) {
  const calls = await page.evaluate(() => {
    const { gestures, send } = window
    const a = document.createElement('div')
    const b = document.createElement('div')
    const calls: PositionTrace = []
    const up = new PointerEvent('pointerup', {
      pointerId: 501,
      pointerType: 'touch',
      bubbles: true,
    })
    const one = gestures(a, {
      recognizers: ['multi'],
      onGesture(e) {
        if (e.phase === 'end') {
          up.stopImmediatePropagation()
          send(b, 'down', 100)
        }
      },
    })
    const two = gestures(b, {
      recognizers: ['multi'],
      onGesture: (e) => {
        if (e.center.x >= 100) calls.push([e.phase, e.center.x])
      },
    })
    send(a, 'down', 5)
    send(b, 'down', 10)
    document.body.dispatchEvent(up)
    send(document.body, 'up', 130)
    send(b, 'down', 200)
    send(document.body, 'up', 230)
    one.destroy()
    two.destroy()
    return calls
  })
  assert.deepEqual(calls, [
    ['start', 100],
    ['end', 130],
    ['start', 200],
    ['end', 230],
  ])
}

// A window capture handler runs before the document observes the change. A
// document bubble handler may run after that snapshot but before the callbacks.
export async function verifyVisibility(page: Page) {
  for (const phase of ['window', 'document', 'active', 'blocked']) {
    const result = await page.evaluate((phase) => {
      const { gestures, send } = window
      const el = document.createElement('div')
      const trace: [number, number | string][] = []
      const early = phase === 'window' ? window : document
      early.addEventListener(
        'visibilitychange',
        (e) => {
          if (phase === 'blocked') e.stopImmediatePropagation()
          send(el, 'down', 40, 2)
        },
        { capture: phase === 'window', once: true },
      )
      const bindings = Array.from({ length: 8 }, (_, i) =>
        gestures(el, {
          recognizers: phase === 'blocked' ? ['transform'] : ['multi'],
          onGesture: (e) => {
            if (e.phase === 'end' || e.phase === 'cancel') trace.push([i, e.reason ?? e.phase])
            else if (e.phase === 'start' && phase === 'blocked') trace.push([i, e.contacts.length])
          },
        }),
      )
      if (phase === 'active' || phase === 'blocked') send(el, 'down', 10, 1)
      Object.defineProperty(document, 'hidden', { value: true, configurable: true })
      try {
        document.dispatchEvent(new Event('visibilitychange'))
      } finally {
        Reflect.deleteProperty(document, 'hidden')
      }
      send(document.body, 'move', 90, 2)
      send(document.body, 'up', 100, 2)
      send(document.body, 'up', 45, 1)
      for (const binding of bindings) binding.destroy()
      return trace
    }, phase)
    const sequence = (value: number | string) => Array.from({ length: 8 }, (_, i) => [i, value])
    assert.deepEqual(
      result,
      phase === 'blocked'
        ? [...sequence(2), ...sequence('end')]
        : phase === 'active'
          ? [...sequence('hidden'), ...sequence('end')]
          : sequence(phase === 'window' ? 'hidden' : 'end'),
      phase,
    )
  }
}
