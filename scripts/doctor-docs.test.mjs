/** Tests for `docs-notary doctor`. Run: node --test scripts/doctor-docs.test.mjs */
import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import test from 'node:test'
import { doctor } from './doctor-docs.mjs'
import { renderIndex } from './gen-docs-index.mjs'

const DEP = { devDependencies: { '@puralex/docs-notary': '1.6.0' } }
const pkg = (scripts) => JSON.stringify({ name: 'host', scripts, ...DEP })

/** Findings keyed by topic for a tracked tree holding `files` plus a fresh index. */
async function diagnose(files, { index = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'docs-doctor-'))
  const write = (path, content) => {
    mkdirSync(join(root, dirname(path)), { recursive: true })
    writeFileSync(join(root, path), content)
  }
  try {
    for (const [path, content] of Object.entries(files)) write(path, content)
    if (index) for (const [path, content] of renderIndex(root)) write(path, content)
    execFileSync('git', ['init', '-q'], { cwd: root, stdio: 'pipe' })
    execFileSync('git', ['add', '-A'], { cwd: root, stdio: 'pipe' })
    return Object.fromEntries((await doctor(root)).map(({ topic, level, message }) => [topic, { level, message }]))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

test('a package.json script alone is not enforcement', async () => {
  const { gate, docs } = await diagnose({ 'package.json': pkg({ 'lint:docs': 'docs-notary check' }) })
  assert.equal(docs.level, 'ok')
  assert.equal(gate.level, 'fail')
})

test('CI and git hooks count, directly or through a chain of scripts; CI alone needs a look', async () => {
  const chain = pkg({ 'lint:docs': 'docs-notary check', verify: 'pnpm lint:docs && pnpm test' })
  const ci = { 'package.json': chain, '.gitlab/docs.yml': '- npm run -s lint:docs\n' }
  const hook = { 'package.json': chain, '.husky/pre-push': 'pnpm run verify\n' }
  for (const [level, files] of [
    ['warn', { '.github/workflows/ci.yml': '- run: npx docs-notary check --format github\n' }],
    ['warn', ci],
    ['ok', hook],
    ['ok', { ...ci, ...hook }],
  ]) {
    const { gate } = await diagnose(files)
    assert.equal(gate.level, level, gate.message)
    if (level === 'warn') assert.match(gate.message, /confirm CI is enabled/)
  }
})

test('a comment, a similar script name, or another docs-notary command is not a wire', async () => {
  for (const ci of ['# npm run lint:docs\n', '- run: npm run lint:docs:advisory\n', '- run: npx docs-notary impact\n']) {
    const { gate } = await diagnose({
      'package.json': pkg({ 'lint:docs': 'docs-notary check', 'lint:docs:advisory': 'docs-notary advisory' }),
      '.github/workflows/ci.yml': ci,
    })
    assert.equal(gate.level, 'fail', ci)
  }
})

test('a chained script and an indirect runner are warnings, not proof', async () => {
  const chained = await diagnose({ 'package.json': pkg({ 'lint:docs': 'docs-notary check', verify: 'npm run lint:docs' }) })
  assert.equal(chained.gate.level, 'warn')
  assert.match(chained.gate.message, /verify/)
  const runner = await diagnose({ 'package.json': pkg({}), 'tools/gate.mjs': "exec('docs', ['docs-notary', 'check'])\n" })
  assert.equal(runner.gate.level, 'warn')
  assert.match(runner.gate.message, /tools\/gate\.mjs/)
})

test('a tree in another directory is named', async () => {
  const { docs } = await diagnose({ 'app/docs/index.json': '{\n  "generated": "scripts/gen-docs-index.mjs"\n}\n' }, { index: false })
  assert.equal(docs.level, 'fail')
  assert.match(docs.message, /app\/docs\/index\.json.*docsDir/)
})

test('an outdated vendored copy is reported', async () => {
  const { engine, hooks } = await diagnose({ 'package.json': '{"name":"host"}', 'scripts/check-docs.mjs': '// old\n' })
  assert.equal(engine.level, 'warn')
  assert.match(engine.message, /differs/)
  assert.equal(hooks.level, 'warn')
})
