import assert from 'node:assert/strict'

export async function verifyReentry(page) {
  // B was bound before A's release. Its next press may reuse A's pointer ID.
  for (const type of ['up', 'cancel']) {
    for (const restart of [false, true]) {
      const actual = await page.evaluate(
        ({ type, restart }) => {
          const { gestures, send } = window
          const a = document.createElement('div')
          const b = document.createElement('div')
          const trace = []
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

export async function verifyInterrupts(page) {
  for (const reason of ['escape', 'blur', 'pagehide', 'hidden']) {
    const result = await page.evaluate((reason) => {
      const { gestures, send } = window
      const trace = []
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
          delete document.hidden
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
export async function verifyCaptureLoss(page) {
  const trace = await page.evaluate(() => {
    const { gestures, send } = window
    const pad = document.createElement('div')
    const calls = []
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
