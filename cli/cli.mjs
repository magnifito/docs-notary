#!/usr/bin/env node
/**
 * Package entry point: `npx docs-notary <command>` run from the host
 * repository's root. Each command is one of the scripts; flags after the
 * command pass straight through (`--apply`, `--dry-run`, `--check`, `--all`).
 * Vendoring the scripts and running them with `node` directly stays supported —
 * this file only dispatches.
 */
import { readFileSync } from 'node:fs'
import { runMain } from '../scripts/docs-run.mjs'

const COMMANDS = {
  init: ['init-docs.mjs', 'give this repo a gated docs tree'],
  new: ['new-doc.mjs', 'write a gate-clean document at <path>'],
  mv: ['mv-doc.mjs', 'git mv + restamp + regenerate (promotion)'],
  check: ['check-docs.mjs', 'run the blocking gate'],
  verify: ['verify-docs.mjs', 'RUNS command evidence (explicit only), hashes path evidence, --stamp verified_on'],
  advisory: ['check-docs-advisory.mjs', 'non-blocking drift report'],
  impact: ['impact-docs.mjs', 'documents whose claims cover the changed paths'],
  context: ['context-docs.mjs', 'selected documents with an authority banner, within a budget'],
  export: ['context-docs.mjs', 'one JSON record per heading (--jsonl) for RAG stores'],
  doctor: ['doctor-docs.mjs', 'is the gate wired, are the hooks live, is the copy current'],
  gen: ['gen-docs-index.mjs', 'regenerate INDEX.md and index.json'],
  fix: ['fix-docs-frontmatter.mjs', 'restamp kind/module after moves'],
  migrate: ['migrate-docs.mjs', 'one-shot migration (needs a map)'],
}

const command = process.argv[2]

if (command === '--version' || command === '-v') {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  console.log(pkg.version)
  process.exit(0)
}

const help = ['--help', '-h', 'help'].includes(command)
if (help || !Object.hasOwn(COMMANDS, command ?? '')) {
  // Asked for, usage is the answer and goes to stdout; otherwise it is an error.
  const print = help ? console.log : console.error
  print('usage: docs-notary <command> [flags]\n')
  for (const [name, [, description]] of Object.entries(COMMANDS)) {
    print(`  ${name.padEnd(10)} ${description}`)
  }
  print('  --version  print the package version')
  print('\ndocs-notary <command> --help prints the flags of one command.')
  process.exit(help ? 0 : 2)
}

// `export` is `context --jsonl`: the command word carries the flag so the
// module keeps one entry point.
if (command === 'export' && !process.argv.includes('--jsonl')) process.argv.push('--jsonl')

// Every script parses `process.argv.slice(2)` as its own arguments, so the
// dispatcher must not leave the command word in place — otherwise a script
// invoked through the CLI sees an extra leading positional that direct
// invocation (`node scripts/foo.mjs ...`) never would.
process.argv.splice(2, 1)

const mod = await import(new URL(`../scripts/${COMMANDS[command][0]}`, import.meta.url))
await runMain(mod.main)
