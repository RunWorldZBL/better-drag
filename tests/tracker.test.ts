import assert from 'node:assert/strict'
import test from 'node:test'
import { verifyIssueLinks } from '../tools/verify-issues.ts'

const repo = 'https://github.com/RunWorldZBL/better-drag'
const url = `${repo}/issues/20`
const entry = `| [Q12](decision) | [#20 Nested drag](${url}) |`
const issue = {
  url,
  title: '[Q12] Nested drag',
  state: 'OPEN',
  parent: { url: `${repo}/issues/1` },
  assignees: { totalCount: 1 },
  blockedBy: { totalCount: 0, nodes: [] },
  comments: { nodes: [] },
}
const item = { content: issue, status: { name: 'In Progress' }, isArchived: false }

test('the live project check detects swapped issues, missing owners and unsupported closure', () => {
  assert.deepEqual(verifyIssueLinks(entry, [item]), [url])
  assert.throws(() => verifyIssueLinks(entry, []), /missing/)
  assert.throws(() => verifyIssueLinks(entry, [{ ...item, isArchived: true }]), /missing/)
  for (const change of [
    { title: '[Q33] Other' },
    { parent: null },
    { assignees: { totalCount: 0 } },
  ]) {
    assert.throws(
      () => verifyIssueLinks(entry, [{ ...item, content: { ...issue, ...change } }]),
      /Q12/,
    )
  }
  const done = { ...item, status: { name: 'Done' } }
  assert.throws(() => verifyIssueLinks(entry, [done]), /status/)
  const closed = { ...issue, state: 'CLOSED' }
  assert.throws(() => verifyIssueLinks(entry, [{ ...done, content: closed }]), /evidence/)
  const body = [
    '## 验收记录',
    '**结论** 通过',
    '**结果** 点击保持原位',
    '**复验** ./tools/dev check',
    `${repo}/commit/${'a'.repeat(40)}`,
  ].join('\n')
  const complete = { ...closed, comments: { nodes: [{ body }] } }
  for (const invalid of [
    '已完成',
    body.replace('通过', '待人工'),
    body.replace('**复验**', ''),
    body.replace('**结果**', ''),
    body.replace('/commit/', '/tree/'),
    body.replace('better-drag/', 'better-drag-docs/'),
  ]) {
    const content = { ...closed, comments: { nodes: [{ body: invalid }] } }
    assert.throws(() => verifyIssueLinks(entry, [{ ...done, content }]), /evidence/)
  }
  const blockedBy = { totalCount: 1, nodes: [{ state: 'OPEN' }] }
  assert.throws(
    () => verifyIssueLinks(entry, [{ ...done, content: { ...complete, blockedBy } }]),
    /blocker/,
  )
  assert.deepEqual(verifyIssueLinks(entry, [{ ...done, content: complete }]), [url])
})
