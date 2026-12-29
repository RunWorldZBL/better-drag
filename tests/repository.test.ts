import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, globSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, posix, relative, resolve, sep } from 'node:path'
import { test } from 'node:test'
import ts from 'typescript'

const root = dirname(import.meta.dirname)
const read = (path: string) => readFileSync(join(root, path), 'utf8')

test('new source, tests and tooling use TypeScript by default', () => {
  // Include work in progress, but leave ignored build products and local SDKs alone.
  const files = execFileSync(
    'git',
    ['ls-files', '-z', '--cached', '--others', '--exclude-standard'],
    {
      cwd: root,
      encoding: 'utf8',
    },
  ).split('\0')
  const javascript = files.filter(
    (file) => /\.(?:[cm]?js|jsx)$/i.test(file) && existsSync(join(root, file)),
  )
  // GitHub downloads must run directly in a browser. Only these generated
  // outputs are JS. The package test reproduces them from TypeScript.
  const downloads = [
    'browser/1.1.0-dev.1/better-drag.esm.js',
    'browser/1.1.0-dev.1/better-drag.full.esm.js',
    'browser/1.1.0-dev.1/better-drag.full.min.js',
    'browser/1.1.0-dev.1/better-drag.min.js',
  ]
  assert.deepEqual(javascript.sort(), downloads, 'Use .ts or .tsx for source and tooling')
  const checksums = downloads.map((file) => {
    const digest = createHash('sha256')
      .update(readFileSync(join(root, file)))
      .digest('hex')
    return `${digest}  ${posix.basename(file)}\n`
  })
  assert.equal(read('browser/1.1.0-dev.1/SHA256SUMS'), checksums.join(''))

  // Ask TypeScript to resolve includes, inherited options and exclusions.
  const checked = new Set<string>()
  for (const config of [
    'tsconfig.check.json',
    'tests/core/tsconfig.json',
    'tests/native/tsconfig.json',
    'tests/comparisons/tsconfig.json',
    // test:vue runs vue-tsc on the extracted starter, including the SFC template.
    'examples/starters/vue/tsconfig.json',
    // tools/test-web-starters.ts builds these against their own framework and the published package.
    'examples/starters/angular/tsconfig.json',
    'examples/starters/solid/tsconfig.json',
    'examples/starters/svelte/tsconfig.json',
  ]) {
    const project = ts.getParsedCommandLineOfConfigFile(
      join(root, config),
      {},
      {
        ...ts.sys,
        onUnRecoverableConfigFileDiagnostic(error) {
          assert.fail(ts.flattenDiagnosticMessageText(error.messageText, '\n'))
        },
      },
      undefined,
      undefined,
      config === 'examples/starters/svelte/tsconfig.json'
        ? [{ extension: '.svelte', isMixedContent: true, scriptKind: ts.ScriptKind.Deferred }]
        : undefined,
    )
    assert.ok(project?.options.strict && !project.options.noCheck, config)
    for (const file of project.fileNames) checked.add(resolve(file))
  }
  // test:native compiles this Jest suite against the isolated React Native template.
  checked.add(join(root, 'tests/native/render.test.tsx'))
  const uncovered = files.filter(
    (file) =>
      /\.(?:[cm]?ts|tsx|svelte)$/i.test(file) &&
      existsSync(join(root, file)) &&
      !checked.has(join(root, file)),
  )
  assert.deepEqual(uncovered, [], 'Add new TypeScript sources to a strict project')
})

test('vendored skill names, directories and file contents match the upstream lock', () => {
  const lock: {
    source: string
    commit: string
    paths: Record<string, string>
    sha256: Record<string, string>
  } = JSON.parse(read('.agents/skills.lock.json'))
  assert.equal(lock.source, 'https://github.com/mattpocock/skills')
  assert.match(lock.commit, /^[0-9a-f]{40}$/)
  const upstream = `${lock.source}/tree/${lock.commit}`
  assert.ok(read('docs/agents/workflow.md').includes(upstream), upstream)
  const skills = join(root, '.agents/skills')
  const directories = new Set<string>()
  const hashes: Record<string, string> = {}
  for (const entry of readdirSync(skills, { recursive: true, withFileTypes: true })) {
    const file = join(entry.parentPath, entry.name)
    const path = relative(skills, file).split(sep).join('/')
    if (entry.isDirectory()) directories.add(path)
    else {
      assert.ok(entry.isFile(), path)
      hashes[path] = createHash('sha256').update(readFileSync(file)).digest('hex')
    }
  }
  assert.deepEqual(hashes, lock.sha256)
  const expected = new Set<string>()
  for (const path of Object.keys(lock.sha256)) {
    for (let dir = posix.dirname(path); dir !== '.'; dir = posix.dirname(dir)) {
      expected.add(dir)
    }
  }
  assert.deepEqual(directories, expected)
  assert.deepEqual(readdirSync(skills).sort(), ['LICENSE', ...Object.keys(lock.paths)].sort())
  assert.match(read('.agents/skills/LICENSE'), /^MIT License\r?\n/)
  for (const [name, path] of Object.entries(lock.paths)) {
    assert.match(path, /^skills\/[a-z-]+\/[a-z0-9-]+$/)
    assert.equal(posix.basename(path), name)
    const skill = read(`.agents/skills/${name}/SKILL.md`)
    assert.equal(/^name:\s*(\S+)\s*$/m.exec(skill)?.[1], name)
  }
})

test('repository guidance includes the domain, issue workflow and decision records', () => {
  for (const file of [
    'AGENTS.md',
    'README.md',
    'GLOSSARY.md',
    'docs/agents/domain.md',
    'docs/agents/issue-tracker.md',
  ]) {
    assert.ok(read(file).trim(), file)
  }
  assert.ok(statSync(join(root, 'docs/adr')).isDirectory())
})

test('each triage role maps to the same GitHub label', () => {
  const table = read('docs/agents/triage-labels.md').replaceAll('`', '')
  const rows = table.matchAll(/^\s*\|?\s*([a-z][a-z-]*)\s*\|\s*([a-z-]+)\s*\|/gm)
  const labels = new Map(Array.from(rows, ([, role, label]) => [role, label]))
  for (const role of [
    'needs-triage',
    'needs-info',
    'ready-for-agent',
    'ready-for-human',
    'wontfix',
  ]) {
    assert.equal(labels.get(role), role)
  }
})

test('the repository opens in Simplified Chinese and links both README languages', () => {
  const chinese = read('README.md')
  assert.ok(chinese.includes('## 快速开始'), 'Expected a Chinese quick start on the homepage')
  assert.ok(chinese.includes('href="README.en.md">English</a>'))
  const english = read('README.en.md')
  assert.ok(english.includes('## Quick start'))
  assert.ok(english.includes('href="README.md">简体中文</a>'))
})

test('relative links in project Markdown resolve on disk', () => {
  const pages = globSync(['**/*.md', '.github/**/*.md'], {
    cwd: root,
    exclude: [
      '**/{.agents,.local,node_modules,dist,coverage,build,.artifacts,Pods,DerivedData,test-results,playwright-report}/**',
    ],
  })
  // Inline links, images and reference definitions, excluding code examples.
  const links = /(?:\]\(\s*|^ {0,3}\[[^\]\n]+\]:\s*)(?:<([^>\n]+)>|((?:[^\s()]|\([^()\n]*\))+))/gm
  for (const page of pages) {
    const markdown = read(page)
      .replace(/^(```|~~~).*?^\1\s*$/gms, '')
      .replace(/`[^`\n]*`/g, '')
    for (const match of markdown.matchAll(links)) {
      const target = (match[1] ?? match[2])?.split(/[?#]/, 1)[0]
      if (!target || /^(?:[a-z][\w+.-]*:|\/)/i.test(target)) continue
      const file = resolve(root, dirname(page), decodeURIComponent(target))
      assert.ok(existsSync(file), `${page} → ${target}`)
    }
  }
})

test('each decision maps to one acceptance issue, an implementation and a verification source', () => {
  const rows = read('docs/project/traceability.md')
    .split('\n')
    .filter((line) => line.startsWith('| [Q'))
  const expected = Array.from({ length: 43 }, (_, i) => i + 1)
  assert.equal(rows.length, expected.length)
  const tickets = new Set<string>()
  for (const [index, row] of rows.entries()) {
    const q = expected[index]
    const [decision, ticket, source, evidence] = row
      .split('|')
      .slice(1)
      .map((s) => s.trim())
    assert.ok(q && decision && ticket && source && evidence, row)
    assert.ok(
      decision.startsWith(`[Q${q}](https://github.com/RunWorldZBL/better-drag/blob/`),
      decision,
    )
    assert.match(decision, /\/blob\/[a-f0-9]{40}\/docs\/project\/decisions\.md#L\d+\)$/)
    const repo = [28, 35, 36, 37, 38, 39, 40, 42, 43].includes(q)
      ? 'better-drag-docs'
      : 'better-drag'
    const url = ticket.match(
      /\]\((https:\/\/github\.com\/RunWorldZBL\/better-drag(?:-docs)?\/issues\/[1-9]\d*)\)$/,
    )?.[1]
    assert.ok(url?.includes(`/${repo}/issues/`), ticket)
    assert.ok(url && !tickets.has(url), `Reused issue for Q${q}`)
    tickets.add(url)
    for (const ref of [source, evidence]) {
      assert.match(
        ref,
        /\]\(https:\/\/github\.com\/RunWorldZBL\/better-drag(?:-docs)?\/blob\/[a-f0-9]{40}\/[^)]+#L[1-9]\d*\)/,
      )
    }
    assert.notEqual(source, evidence, `Missing independent evidence for Q${q}`)
  }
})
