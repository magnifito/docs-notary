/** Tests for `scripts/docs-links.mjs`, and for the link repair `mv` does with it. */
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { checkDocs } from './check-docs.mjs'
import { links } from './docs-links.mjs'
import { writeIndex } from './gen-docs-index.mjs'
import { mvDoc } from './mv-doc.mjs'

const doc = (kind, body, extra = '', status = 'active') =>
  `---\ntitle: T\nkind: ${kind}\nstatus: ${status}\nupdated: 2026-08-27\n${extra}---\n${body}`

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'docs-links-'))
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, dirname(path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
  const git = (...args) => execFileSync('git', args, { cwd: root, stdio: 'pipe' })
  git('init', '-q')
  git('config', 'user.email', 'test@example.test')
  git('config', 'user.name', 'Test')
  git('config', 'commit.gpgsign', 'false')
  git('config', 'core.autocrlf', 'false')
  git('add', '-A')
  git('commit', '-qm', 'fixture')
  return { root, git, read: (path) => readFileSync(join(root, path), 'utf8') }
}

const targets = (body) => links(body).map(({ target }) => target)

test('links are found with titles, angle brackets, fragments and as definitions', () => {
  assert.deepEqual(targets('[a](a.md "t") [b](<b.md>) [c](c.md#x) [d](<d.md#y> \'t\')\n\n[e]: e.md\n'), ['a.md', 'b.md', 'c.md', 'd.md', 'e.md'])
})

test('a link followed by a parenthesis in prose is still one link', () => {
  assert.deepEqual(targets('| [s](s.md#x) (storage, the decision) |'), ['s.md'])
})

test('links in code are examples', () => {
  assert.deepEqual(targets('```md\n[a](a.md)\n```\n[b](b.md)\n'), ['b.md'])
  assert.deepEqual(targets('````\n```\n[a](a.md)\n```\n````\n[b](b.md)\n'), ['b.md'])
  assert.deepEqual(targets('~~~\n```\n[a](a.md)\n~~~\n[b](b.md)\n'), ['b.md'])
  assert.deepEqual(targets('write `[a](a.md)`, as in [`b`](b.md)\n'), ['b.md'])
})

test('offsets point at the path, so a rewrite keeps the title and fragment', () => {
  const body = 'x\n[a](<sub/a.md#frag> "t")'
  const [{ start, end }] = links(body)
  assert.equal(body.slice(start, end), 'sub/a.md')
})

test('the gate reports a dead link with a title, on its line, and ignores one in a fence', () => {
  const { root } = fixture({ 'docs/engineering/x.md': doc('engineering', '\n# X\n\n```\n[a](gone.md)\n```\n\n[b](dead.md "t")\n') })
  try {
    writeIndex(root)
    const found = checkDocs(root)
    assert.deepEqual(found.map(({ rule, message, line }) => [rule, message, line]), [['link', 'dead link -> dead.md', 14]])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('mv leaves a gate-clean tree: inbound, outbound, frontmatter and tracked references', () => {
  const { root, read } = fixture({
    'AGENTS.md': 'Read docs/engineering/x.md, not vendor/docs/engineering/x.md or https://h.test/docs/engineering/x.md.\n',
    'docs/engineering/x.md': doc('engineering', '\n[y](y.md#top "Y") ![i](img/i.png) [root](docs/engineering/y.md)\n\n```\n[y](y.md)\n```\n'),
    'docs/engineering/y.md': doc('engineering', '\n[x](<x.md#a>)\n\n[ref]: ./x.md\n', 'implements: docs/engineering/x.md\n'),
    'docs/engineering/img/i.png': '',
  })
  try {
    const { rewritten } = mvDoc(root, 'docs/engineering/x.md', 'docs/plans/deep/x.md')
    assert.deepEqual(rewritten.sort(), ['AGENTS.md', 'docs/engineering/y.md'])
    const moved = read('docs/plans/deep/x.md')
    assert.ok(moved.includes('[y](../../engineering/y.md#top "Y") ![i](../../engineering/img/i.png) [root](docs/engineering/y.md)'), moved)
    assert.ok(moved.includes('```\n[y](y.md)\n```'), 'a sample in a fence is not a link')
    assert.match(moved, /^promoted_from: docs\/engineering\/x\.md$/m)
    const y = read('docs/engineering/y.md')
    assert.ok(y.includes('[x](<../plans/deep/x.md#a>)') && y.includes('[ref]: ../plans/deep/x.md'), y)
    assert.match(y, /^implements: docs\/plans\/deep\/x\.md$/m)
    assert.equal(read('AGENTS.md'), 'Read docs/plans/deep/x.md, not vendor/docs/engineering/x.md or https://h.test/docs/engineering/x.md.\n')
    assert.deepEqual(checkDocs(root).filter(({ severity }) => severity === 'error'), [])
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('rewritten links do not pass for rewritten prose in a promotion', () => {
  const { root, git } = fixture({
    'docs/reference/a.md': doc('reference', '\nSame words, [b](b.md).\n', '', 'reference'),
    'docs/reference/b.md': doc('reference', '\n# B\n', '', 'reference'),
  })
  try {
    const base = `${execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root })}`.trim()
    mvDoc(root, 'docs/reference/a.md', 'docs/product/a.md')
    git('add', '-A')
    const rules = checkDocs(root, undefined, { base }).map(({ rule }) => rule)
    assert.ok(rules.includes('promoted-verbatim'), rules.join())
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
