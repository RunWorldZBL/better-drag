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
