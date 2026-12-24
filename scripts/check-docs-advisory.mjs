#!/usr/bin/env node
/**
 * ADVISORY documentation checks — reported, never blocking. Wire it wherever
 * the host project keeps its non-blocking checks; it exits 0 whatever
 * it finds, and 2 only for arguments it cannot use. Arguments are documents or
 * folders that narrow the report.
 *
 * Three things the blocking gate deliberately refuses to assert (design section
 * 5.3 — github.com/magnifito/docs-notary), because any one of them would fail
 * a push for a reason unrelated to the change that triggered it:
 *
 *   1. `code-pointer` — `code:` pointers that no longer resolve. An ordinary
 *      refactor moves a directory; the doc is then wrong, but the refactor is not.
 *   2. `updated-drift` — a document whose TEXT changed in a commit later than the
 *      date its author stamped. Renames, frontmatter-only commits, sweeps over
 *      many documents and a commit made the next day do not count. The field means "last substantive change, per the
 *      author" (section 4.6), so a whitespace commit legitimately moves git's
 *      date and not the field's.
 *   3. `verification-drift` — a `state` document whose `code:` has changed since
 *      its `verified_on`. The claim is unverified, not wrong. Blocking would let
 *      any commit under `code:` fail the docs gate, which is how a gate gets
 *      bypassed rather than fixed.
 *
 * All three are worth knowing and none is worth blocking on. Each is a rule id:
 * a project silences one block by setting that id to `off`.
 */
import { appendFileSync, readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { parseFrontmatter } from './docs-frontmatter.mjs'
import { loadConfig } from './docs-config.mjs'
import { isExempt, kindForPath } from './docs-taxonomy.mjs'
import { isIsoDate, nextDay } from './docs-dates.mjs'
import { lastBodyChanges, lastCommitDates, listDocs, repoRoot } from './docs-fs.mjs'
import { runDirect, runMain } from './docs-run.mjs'
import { readArgs } from './docs-args.mjs'
import { UserError } from './docs-errors.mjs'

/**
 * The drift list is capped: any commit that touches many documents at once — the
 * migration that seeded every `updated:` field, a tree-wide rename — moves git's
 * date on all of them and would otherwise print hundreds of lines nobody reads.
 */
const DRIFT_CAP = 20

/**
 * Print each line, and collect it: in CI nobody reads a green job's stdout, so
 * when GITHUB_STEP_SUMMARY is set the same report is appended there and drift
 * becomes visible on the run page without blocking anything.
 */
function reporter() {
  const lines = []
  const emit = (line) => {
    console.log(line)
    lines.push(line)
  }
  emit.flush = () => {
    const summary = process.env.GITHUB_STEP_SUMMARY
    if (!summary) return
    appendFileSync(summary, `### docs advisory\n\n\`\`\`\n${lines.join('\n')}\n\`\`\`\n`)
  }
  return emit
}

/**
 * The documents to report on: all of them, or those named by `scope` — documents
 * or folders, relative to the repository root. A scope that matches nothing is an
 * error, because "no drift" about zero documents reads as a clean result.
 */
function inScope(docs, scope) {
  if (scope.length === 0) return docs
  const wanted = scope.map((path) => path.replaceAll('\\', '/').replace(/^\.\//, '').replace(/\/+$/, ''))
  for (const path of wanted) {
    if (!docs.some((doc) => doc === path || doc.startsWith(`${path}/`))) throw new UserError(`no document at ${path}`)
  }
  return docs.filter((doc) => wanted.some((path) => doc === path || doc.startsWith(`${path}/`)))
}

export function main() {
  const { paths: scope } = readArgs('advisory', 'advisory [<doc or folder>…]', { paths: Infinity, folders: true })
  const root = repoRoot()
  const config = loadConfig(root)
  // Somebody who names a scope wants every document in it.
  const cap = scope.length > 0 ? Infinity : DRIFT_CAP
  const deadCode = []
  const claimed = new Map()
  const unverified = []

  // One walk of the history, reused for every date lookup below.
  const dates = lastCommitDates(root)

  for (const path of inScope(listDocs(root, config), scope)) {
    if (isExempt(config, path)) continue
    const { data } = parseFrontmatter(readFileSync(join(root, path), 'utf8'))

    if (data.code) {
      const target = data.code.split('#')[0].replace(/\/$/, '')
      if (target && !existsSync(join(root, target))) deadCode.push({ path, target })
    }

    // `updated` is a UTC date and git's is the author's local one, and work is
    // often committed the morning after, so one day apart is not drift.
    if (isIsoDate(data.updated)) {
      const grace = nextDay(data.updated)
      if ((dates.get(path) ?? '') > grace) claimed.set(path, { stamped: data.updated, grace })
    }

    // A reflection document claims something is true as of `verified_on`. When
    // the code it points at has moved since, the claim is unverified.
    if (kindForPath(config, path) === 'state' && data.verified_on && data.code) {
      const moved = dates.get(data.code.split('#')[0].replace(/\/$/, '')) ?? ''
      if (moved && moved > data.verified_on) {
        unverified.push({ path, verified: data.verified_on, code: data.code, moved })
      }
    }
  }

  // The cheap date above only shortlists; this reads what the commits changed.
  const edits = lastBodyChanges(root, config.docsDir, new Map([...claimed].map(([path, { grace }]) => [path, grace])))
  const drifted = [...claimed]
    .filter(([path]) => edits.has(path))
    .map(([path, { stamped }]) => ({ path, stamped, committed: edits.get(path) }))

  const emit = reporter()

  /** A block carries its rule id, and a project silences it with `off`. */
  const on = (id) => config.rules[id] !== 'off'

  if (on('code-pointer')) {
    if (deadCode.length === 0) emit('docs advisory [code-pointer]: every `code:` pointer resolves')
    else {
      emit(`docs advisory [code-pointer]: ${deadCode.length} dead \`code:\` pointer(s)`)
      for (const { path, target } of deadCode) emit(`  ${path} -> ${target}`)
    }
  }

  if (on('updated-drift')) {
    if (drifted.length === 0) emit('docs advisory [updated-drift]: no `updated:` drift')
    else {
      emit(`docs advisory [updated-drift]: ${drifted.length} doc(s) edited after their \`updated:\` date`)
      for (const { path, stamped, committed } of drifted.slice(0, cap)) {
        emit(`  ${path} — frontmatter ${stamped}, text last changed ${committed}`)
      }
      if (drifted.length > cap) emit(`  … and ${drifted.length - cap} more`)
    }
  }

  if (on('verification-drift')) {
    if (unverified.length === 0) emit('docs advisory [verification-drift]: no verification drift')
    else {
      emit(`docs advisory [verification-drift]: ${unverified.length} state doc(s) whose code changed after \`verified_on\``)
      for (const { path, verified, code, moved } of unverified.slice(0, cap)) {
        emit(`  ${path} — verified ${verified}, ${code} changed ${moved}`)
      }
      if (unverified.length > cap) emit(`  … and ${unverified.length - cap} more`)
    }
  }

  emit.flush()
}

if (runDirect(import.meta.url)) runMain(main)
