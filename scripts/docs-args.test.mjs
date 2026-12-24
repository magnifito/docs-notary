/** Tests for `scripts/docs-args.mjs`. Run: node --test scripts/docs-args.test.mjs */
import { strict as assert } from 'node:assert'
import test from 'node:test'
import { parseArgs, UsageError } from './docs-args.mjs'

const SPEC = { values: ['--status', '--title'], booleans: ['--adopt'], paths: 2 }

test('a boolean flag does not consume the argument after it', () => {
  const { flags, paths } = parseArgs(['--adopt', 'a.md', 'b.md'], SPEC)
  assert.deepEqual(paths, ['a.md', 'b.md'])
  assert.equal(flags['--adopt'], true)
})

test('values are read as the next token or after an equals sign', () => {
  assert.equal(parseArgs(['--status', 'draft'], SPEC).flags['--status'], 'draft')
  assert.equal(parseArgs(['--status=draft'], SPEC).flags['--status'], 'draft')
  assert.equal(parseArgs(['--title', '-1 experiment'], SPEC).flags['--title'], '-1 experiment')
  assert.equal(parseArgs(['--title=a=b'], SPEC).flags['--title'], 'a=b')
})

test('a command may take folders, as many as given', () => {
  const spec = { paths: Infinity, folders: true }
  assert.deepEqual(parseArgs(['docs/plans', 'docs/a.md', 'docs/b/'], spec).paths, ['docs/plans', 'docs/a.md', 'docs/b/'])
  assert.throws(() => parseArgs(['docs/plans', '--nope'], spec), UsageError)
})

test('what a command does not understand is refused', () => {
  for (const args of [['--nope'], ['--status'], ['--status', '--adopt'], ['--adopt=yes'], ['notes.txt'], ['a.md', 'b.md', 'c.md']]) {
    assert.throws(() => parseArgs(args, SPEC), UsageError, args.join(' '))
  }
  assert.throws(() => parseArgs(['docs/x.md'], {}), /unexpected argument/)
})
