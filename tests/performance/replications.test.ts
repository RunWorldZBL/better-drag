import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import * as evidence from '../../tools/performance/evidence.ts'

const fromDisk = (name: string) => readFileSync(name)
const earlier = 'docs/performance-evidence/26f545c-d-release-cost.json'

test('both repeats must pass and the selected set must be the middle run', async () => {
  assert.equal(await evidence.verifyReplications(), 'e')
})

test('a valid earlier pointerup report cannot replace the selected one', async () => {
  const swap = (path: string) => fromDisk(path === 'reports/release-cost.json' ? earlier : path)
  await assert.rejects(evidence.verifyReplications(swap), /chronological|digest/)
})

test('the archive must include the original failed run and the first passing repeat', async () => {
  for (const name of ['26f545c-c-scale', '26f545c-d-scale']) {
    const change = (path: string) => {
      const bytes = fromDisk(path)
      if (!path.endsWith(`${name}.json`)) return bytes
      const scale: evidence.Reports['scale'] = JSON.parse(bytes.toString('utf8'))
      const pan = scale.scenarios.find((s) => s.kind === 'pan' && s.count === 1000)
      assert.ok(pan?.after.rounds[0])
      pan.after.rounds[0].destroyMs += 0.01
      return Buffer.from(JSON.stringify(scale))
    }
    await assert.rejects(evidence.verifyReplications(change), /digest/)
  }
})
