/** Tests for what `updated-drift` counts as an edit. Run: node --test scripts/check-docs-advisory.test.mjs */
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const ADVISORY = join(dirname(fileURLToPath(import.meta.url)), 'check-docs-advisory.mjs')
const doc = (body, extra = '') => `---\ntitle: T\nkind: engineering\nstatus: active\nupdated: 2026-08-01\n${extra}---\n${body}\n${'filler line\n'.repeat(20)}`

/** Run `steps` against a repository whose first commit holds `files`, then return the advisory report. */
function report(files, steps, args = []) {
  const root = mkdtempSync(join(tmpdir(), 'docs-drift-'))
  const git = (args, date = '2026-08-01') =>
    execFileSync('git', args, {
      cwd: root,
      stdio: 'pipe',
      env: { ...process.env, GIT_AUTHOR_DATE: `${date}T12:00:00Z`, GIT_COMMITTER_DATE: `${date}T12:00:00Z` },
    })
  const write = (path, text) => {
    mkdirSync(join(root, dirname(path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  const commit = (date) => {
    git(['add', '-A'])
    git(['commit', '-qm', 'step'], date)
  }
  try {
    git(['init', '-q'])
    for (const [key, value] of [['user.email', 't@example.test'], ['user.name', 'T'], ['commit.gpgsign', 'false'], ['core.autocrlf', 'false']]) git(['config', key, value])
    for (const [path, text] of Object.entries(files)) write(path, text)
    commit('2026-08-01')
    steps({ write, commit, git, read: (path) => readFileSync(join(root, path), 'utf8') })
    return execFileSync(process.execPath, [ADVISORY, ...args], { cwd: root, encoding: 'utf8', env: { ...process.env, GITHUB_STEP_SUMMARY: '' } })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

const A = 'docs/engineering/a.md'

test('an edit to the text after `updated` is drift, dated by that edit', () => {
  const out = report({ [A]: doc('one') }, ({ write, commit }) => {
    write(A, doc('two'))
    commit('2026-08-10')
    write(A, doc('two', 'summary: later\n'))
    commit('2026-08-20')
  })
  assert.match(out, /1 doc\(s\) edited after/)
  assert.match(out, /a\.md — frontmatter 2026-08-01, text last changed 2026-08-10/)
})

test('frontmatter-only commits, renames and next-day commits are not drift', () => {
  const out = report({ [A]: doc('one'), 'docs/engineering/b.md': doc('b'), 'docs/engineering/c.md': doc('c') }, ({ write, commit, git }) => {
    write('docs/engineering/c.md', doc('c edited'))
    commit('2026-08-02')
    write(A, doc('one', 'summary: later\n'))
    git(['mv', 'docs/engineering/b.md', 'docs/engineering/renamed.md'])
    commit('2026-08-10')
  })
  assert.match(out, /no `updated:` drift/)
})

test('an edit made under an old name still counts after a rename', () => {
  const out = report({ [A]: doc('one') }, ({ write, commit, git }) => {
    write(A, doc('two'))
    commit('2026-08-10')
    git(['mv', A, 'docs/engineering/renamed.md'])
    commit('2026-08-20')
  })
  assert.match(out, /renamed\.md — frontmatter 2026-08-01, text last changed 2026-08-10/)
})

test('a sweep over many documents is not an edit of each', () => {
  const paths = Array.from({ length: 20 }, (_, i) => `docs/engineering/d${i}.md`)
  const out = report(Object.fromEntries(paths.map((path) => [path, doc('one')])), ({ write, commit }) => {
    for (const path of paths) write(path, doc('swept'))
    commit('2026-08-10')
  })
  assert.match(out, /no `updated:` drift/)
})

test('a scope narrows the report to its documents and lifts the cap', () => {
  // One commit per document: a commit touching 20 or more is a sweep, not an edit.
  const paths = Array.from({ length: 22 }, (_, i) => `docs/plans/d${i}.md`)
  const files = Object.fromEntries([A, 'docs/plans-old/x.md', ...paths].map((path) => [path, doc('one')]))
  const steps = ({ write, commit }) => {
    for (const group of [paths.slice(0, 11), paths.slice(11), [A, 'docs/plans-old/x.md']]) {
      for (const path of group) write(path, doc('two'))
      commit('2026-08-10')
    }
  }
  const folder = report(files, steps, ['./docs/plans/'])
  assert.match(folder, /22 doc\(s\) edited after/)
  assert.doesNotMatch(folder, /… and|engineering|plans-old/)
  assert.match(report(files, steps, [A]), /1 doc\(s\) edited after/)
  assert.match(report(files, steps), /24 doc\(s\)[^]*… and 4 more/)
})

test('a scope that matches no document is an error, not a clean report', () => {
  assert.throws(
    () => report({ [A]: doc('one') }, () => {}, ['docs/plan']),
    (error) => error.status === 2 && /no document at docs\/plan/.test(error.stderr.toString()) && error.stdout.toString() === '',
  )
})
