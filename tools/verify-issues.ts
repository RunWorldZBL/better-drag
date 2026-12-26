import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

type Item = {
  isArchived: boolean
  status: { name: string } | null
  content: {
    url?: string
    title: string
    parent: { url: string } | null
    state: string
    assignees: { totalCount: number }
    blockedBy: { totalCount: number; nodes: { state: string }[] }
    comments: { nodes: { body: string }[] }
  } | null
}

export function verifyIssueLinks(markdown: string, items: Item[]) {
  const links: string[] = []
  for (const row of markdown.split('\n').filter((line) => line.startsWith('| [Q'))) {
    const fields = row.split('|')
    const q = fields[1]?.match(/\[Q(\d+)\]/)?.[1]
    const url = fields[2]?.match(
      /\]\((https:\/\/github\.com\/RunWorldZBL\/better-drag(?:-docs)?\/issues\/\d+)\)/,
    )?.[1]
    assert(q && url, row)
    const matches = items.filter((item) => !item.isArchived && item.content?.url === url)
    const issue = matches[0]?.content
    const context = `Q${q} · ${url}`
    assert(matches.length === 1 && issue, `${context} missing or duplicated on board`)
    assert(issue.title.startsWith(`[Q${q.padStart(2, '0')}]`), `${context} mismatched decision`)
    assert.equal(issue.parent?.url, url.replace(/\d+$/, '1'), `${context} parent`)
    assert.equal(issue.assignees.totalCount, 1, `${context} owner`)
    const status = matches[0]?.status?.name
    assert(status && (status === 'Done') === (issue.state === 'CLOSED'), `${context} status`)
    if (issue.state === 'CLOSED') {
      const { nodes, totalCount } = issue.blockedBy
      assert(
        nodes.length === totalCount && nodes.every((b) => b.state === 'CLOSED'),
        `${context} unresolved blocker`,
      )
      const commit = url.replace(/issues\/\d+$/, 'commit/')
      const evidence = [...issue.comments.nodes]
        .reverse()
        .find(({ body }) => /^## 验收记录\s*$/m.test(body))
      assert(
        evidence &&
          /^\*\*结论\*\* 通过\s*$/m.test(evidence.body) &&
          /^\*\*结果\*\* \S/m.test(evidence.body) &&
          /^\*\*复验\*\* \S/m.test(evidence.body) &&
          evidence.body
            .split(commit)
            .slice(1)
            .some((text) => /^[a-f0-9]{40}\b/.test(text)),
        `${context} missing or incomplete evidence`,
      )
    }
    links.push(url)
  }
  return links
}

if (import.meta.main) {
  const query = `query($endCursor: String) {
    user(login:"RunWorldZBL") { projectV2(number:4) { items(first:100,after:$endCursor) {
      pageInfo {hasNextPage endCursor}
      nodes { isArchived status:fieldValueByName(name:"Status") {
        ... on ProjectV2ItemFieldSingleSelectValue {name}
      } content { ... on Issue {url title state parent {url} assignees {totalCount}
          blockedBy(first:50){totalCount nodes{state}} comments(last:20){nodes{body}}} } }
    } } }
  }`
  const pages: { data: { user: { projectV2: { items: { nodes: Item[] } } } } }[] = JSON.parse(
    execFileSync('gh', ['api', 'graphql', '--paginate', '--slurp', '-f', `query=${query}`], {
      encoding: 'utf8',
    }),
  )
  const items: Item[] = pages.flatMap((page) => page.data.user.projectV2.items.nodes)
  const matrix = readFileSync(new URL('../docs/project/traceability.md', import.meta.url), 'utf8')
  const urls = verifyIssueLinks(matrix, items)
  assert.equal(urls.length, 43)
  assert.equal(new Set(urls).size, 43)
  console.log(`Verified ${urls.length} acceptance issues on Better Drag project 4.`)
}
