/** Filesystem and git helpers shared by the docs scripts. */
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, realpathSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { loadConfig } from './docs-config.mjs'
import { UserError } from './docs-errors.mjs'
import { parseFrontmatter } from './docs-frontmatter.mjs'

const real = (path) => {
  try {
    return realpathSync.native(path)
  } catch {
    return path
  }
}

/**
 * The top of the working tree.
 *
 * Git runs a hook with `GIT_DIR` set when the checkout is a linked worktree.
 * With `GIT_DIR` and no `GIT_WORK_TREE`, git takes the CURRENT directory for
 * the top, so a hook that enters a package folder would look for the docs
 * there. When `GIT_DIR` only names the repository the current directory is in
 * anyway, the answer comes from the directory instead. A `GIT_DIR` that names
 * another repository was set on purpose and is obeyed.
 */
export function repoRoot() {
  const revParse = (args, env) =>
    execFileSync('git', ['rev-parse', ...args], { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  const { GIT_DIR, ...env } = process.env
  if (GIT_DIR && !env.GIT_WORK_TREE) {
    try {
      const root = revParse(['--show-toplevel'], env)
      const gitDir = real(revParse(['--absolute-git-dir'], env))
      if ([process.cwd(), root].some((base) => real(resolve(base, GIT_DIR)) === gitDir)) return root
    } catch {
      // The current directory is in no repository: only GIT_DIR can answer.
    }
  }
  try {
    return revParse(['--show-toplevel'], process.env)
  } catch (error) {
    if (error.code === 'ENOENT') throw new UserError('git is not on PATH')
    throw new UserError(`${error.stderr}`.trim().split('\n')[0] || 'not inside a git repository')
  }
}

/** Refuse to report on a tree that is not there: most often a wrong `docsDir`. */
export function requireDocsDir(root, config) {
  if (existsSync(join(root, config.docsDir))) return
  throw new UserError(
    `${config.docsDir}/ does not exist in ${root} — run \`docs-notary init\`, or set "docsDir" in docs-system.config.json`,
  )
}

/**
 * `existsSync` with the case checked, because macOS and Windows resolve
 * `./FOO.md` to `foo.md` and would report a link as live after the file was
 * renamed. The same tree then fails on Linux. EVERY segment is checked against
 * its parent's real listing — a wrong-case directory in the middle of a link
 * is the same defect as a wrong-case basename.
 */
export function existsCaseExact(root, repoRelative, listings = new Map()) {
  if (!existsSync(join(root, repoRelative))) return false
  let dir = root
  for (const segment of repoRelative.split('/')) {
    // One readdir per directory per run, not per link — `listings` is shared
    // across every target checkDocs resolves.
    let names = listings.get(dir)
    if (!names) {
      try {
        names = new Set(readdirSync(dir))
      } catch {
        names = new Set()
      }
      listings.set(dir, names)
    }
    if (!names.has(segment)) return false
    dir = join(dir, segment)
  }
  return true
}

/**
 * Every `.md` under the configured docs directory, repo-relative, POSIX, sorted.
 * Symlinks are not followed — a symlinked directory can cycle back into the
 * tree and hang the walk, and a linked document's real copy is walked anyway.
 */
export function listDocs(root, config = loadConfig(root)) {
  const out = []
  const start = join(root, config.docsDir)
  if (existsSync(start)) walk(start)
  return out.sort()

  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.isFile() && entry.name.endsWith('.md')) {
        out.push(relative(root, full).split(/[\\/]/).join('/'))
      }
    }
  }
}

/**
 * Last commit date for EVERY path, from one `git log` walk. The advisory pass
 * used to spawn one `git log` per document; on a few hundred documents that is
 * a few hundred subprocesses. Newest commits come first, so the first time a
 * path is seen wins. Directories are covered too: a directory's date is the
 * newest date of any path beneath it. A path renamed away is dated by its last
 * content commit, not by the rename that retired it.
 *
 * `core.quotePath=false` is not optional: the default C-quotes any non-ASCII
 * path, so `dir/café.md` would arrive as `"dir/caf\303\251.md"` and never
 * match a lookup.
 */
export function lastCommitDates(root) {
  const dates = new Map()
  let out
  try {
    out = execFileSync(
      'git',
      ['-c', 'core.quotePath=false', 'log', '--name-only', '--format=%x00%ad', '--date=short'],
      { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] },
    )
  } catch {
    return dates
  }
  let current = ''
  for (const line of out.split('\n')) {
    if (line.startsWith('\0')) {
      current = line.slice(1).trim()
      continue
    }
    const path = line.trim()
    if (!path) continue
    if (!dates.has(path)) dates.set(path, current)
    let dir = path
    while (dir.includes('/')) {
      dir = dir.slice(0, dir.lastIndexOf('/'))
      if (!dates.has(dir)) dates.set(dir, current)
    }
  }
  return dates
}

/** A commit touching this many documents is a sweep, not an edit of any one of them. */
const BULK_COMMIT = 20

/**
 * The date of the last commit that changed what each document SAYS, for the
 * documents in `since` whose text changed after the date given there.
 *
 * A plain last-commit date flagged two thirds of the documents in real trees,
 * and almost none of them had been edited. Four things move git's date without
 * moving the text, and each is left out: a rename, a commit that touched only
 * frontmatter, the commit that added the file, and a commit that touched
 * `BULK_COMMIT` documents or more (an adoption, a formatter, a tree-wide
 * rename).
 *
 * Two git processes in all: one `log --raw` names the blobs on either side of
 * every change, one `cat-file --batch` reads them.
 *
 * @param {Map<string, string>} since document path -> the ISO date it claims
 * @returns {Map<string, string>} only the documents with a later change
 */
export function lastBodyChanges(root, docsDir, since) {
  const found = new Map()
  if (since.size === 0) return found
  const git = (args, options) =>
    execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
      cwd: root,
      maxBuffer: 1 << 30,
      stdio: ['pipe', 'pipe', 'pipe'],
      ...options,
    })
  let log
  try {
    log = git(['log', '--raw', '-M', '--no-abbrev', '--format=%x00%ad', '--date=short', '--', docsDir], { encoding: 'utf8' })
  } catch {
    return found // no commits yet
  }
  // Newest first, so a rename is met before the commits that used the old name.
  const nameNow = new Map()
  const changes = []
  for (const commit of log.split('\0').slice(1)) {
    const [date, ...lines] = commit.split('\n')
    const files = lines
      .filter((line) => line.startsWith(':'))
      .map((line) => {
        const [meta, from, to = from] = line.split('\t')
        const [, , before, after, status] = meta.split(' ')
        return { from, to, before, after, status }
      })
      .filter(({ to }) => to.endsWith('.md'))
    for (const { from, to, before, after, status } of files) {
      const path = nameNow.get(to) ?? to
      if (status.startsWith('R')) nameNow.set(from, path)
      if (files.length >= BULK_COMMIT || !/^[MR]/.test(status) || before === after) continue
      if (since.has(path) && date > since.get(path)) changes.push({ path, date, before, after })
    }
  }
  if (changes.length === 0) return found

  const shas = [...new Set(changes.flatMap(({ before, after }) => [before, after]))]
  const batch = git(['cat-file', '--batch'], { input: `${shas.join('\n')}\n` })
  const text = new Map()
  let at = 0
  for (const sha of shas) {
    const eol = batch.indexOf(10, at)
    const size = Number(batch.toString('utf8', at, eol).split(' ')[2])
    if (Number.isNaN(size)) {
      at = eol + 1 // `<sha> missing`, as in a partial clone
      continue
    }
    text.set(sha, parseFrontmatter(batch.toString('utf8', eol + 1, eol + 1 + size)).body.trim())
    at = eol + 1 + size + 1
  }
  for (const { path, date, before, after } of changes) {
    if (found.has(path) || !text.has(before) || !text.has(after)) continue
    if (text.get(before) !== text.get(after)) found.set(path, date)
  }
  return found
}

/** Last commit date for a path, ISO. Empty string for an uncommitted file. */
export function lastCommitDate(root, path) {
  try {
    return execFileSync('git', ['log', '-1', '--format=%ad', '--date=short', '--', path], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim()
  } catch {
    return ''
  }
}

/**
 * Repo-relative paths that changed.
 *
 * With `base`, the diff from the merge base of `base` and `HEAD` to the working
 * tree, TRACKED FILES ONLY — the merge base so commits landed on `base` since
 * the fork are not reported as this branch's work, the working tree so a local
 * run sees edits that are not committed yet. A `base` that does not resolve
 * throws: on a shallow CI checkout `origin/main` often is not fetched, and
 * silently reporting "nothing changed" is the one answer a reader must not get.
 *
 * Without `base`, the working tree plus the index, untracked files included; a
 * repository with no commits at all falls back to the index and the untracked
 * files alone, because there is no `HEAD` to diff against.
 *
 * `core.quotePath=false` for the same reason as `lastCommitDates`: the default
 * C-quotes a non-ASCII path, which would then match no claim.
 */
export function changedPaths(root, base) {
  const git = (args) =>
    execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
      .split('\n')
      .filter(Boolean)
  const untracked = () => git(['ls-files', '--others', '--exclude-standard'])
  if (base) {
    if (!refExists(root, base)) throw new Error(`base ref "${base}" does not resolve — fetch it or omit --base`)
    return git(['diff', '--name-only', mergeBase(root, base)])
  }
  try {
    return [...new Set([...git(['diff', '--name-only', 'HEAD']), ...untracked()])]
  } catch {
    return [...new Set([...git(['diff', '--name-only', '--cached']), ...untracked()])]
  }
}

/** Whether `ref` resolves in this repository. */
export function refExists(root, ref) {
  try {
    execFileSync('git', ['rev-parse', '--verify', '--quiet', ref], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return true
  } catch {
    return false
  }
}

/**
 * The commit `base` and `HEAD` forked from, which is the only honest "before"
 * for a branch: comparing against the TIP of `base` would attribute every
 * commit landed there since the fork to this branch, and would keep reporting
 * a violation for ever once the branch is merged. Falls back to the ref itself
 * when there is no merge base — unrelated histories, or a repository with no
 * `HEAD` yet.
 */
export function mergeBase(root, base) {
  const rev = (args) =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
  try {
    return rev(['merge-base', base, 'HEAD'])
  } catch {
    try {
      return rev(['rev-parse', base])
    } catch {
      return base
    }
  }
}

/**
 * Renames git detected between `ref` and the working tree, as
 * `new path -> old path`. A document that moved without `promoted_from` is
 * still a document with a history, and this is the only way to find it.
 *
 * `core.quotePath=false` for the same reason as `lastCommitDates`: the default
 * C-quotes a non-ASCII path, which would then match no document.
 */
export function renamedFrom(root, ref) {
  const renames = new Map()
  let out
  try {
    out = execFileSync('git', ['-c', 'core.quotePath=false', 'diff', '--name-status', '-M', ref], {
      cwd: root,
      encoding: 'utf8',
      maxBuffer: 1 << 28,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch {
    return renames
  }
  for (const line of out.split('\n')) {
    if (!line.startsWith('R')) continue
    // R<score>\t<old>\t<new>
    const [, from, to] = line.split('\t')
    if (from && to) renames.set(to, from)
  }
  return renames
}

/**
 * Whether any commit in `base..head` touched `path`.
 *
 * A two-point diff cannot answer this: a file created and then moved away
 * inside one branch exists at neither end, so `changedPaths` never lists it,
 * and "it was not at the merge base" reads as "it never existed". The branch's
 * own history is the only place that distinction lives.
 *
 * `core.quotePath=false` for the same reason as `lastCommitDates`. Any git
 * failure — no HEAD, an unresolvable range — answers false, which is the
 * conservative reading: no evidence the branch touched it.
 */
export function touchedInRange(root, base, head, path) {
  try {
    const out = execFileSync(
      'git',
      ['-c', 'core.quotePath=false', 'log', '--format=%H', `${base}..${head}`, '--', path],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    )
    return out.trim() !== ''
  } catch {
    return false
  }
}

/**
 * The content of `path` as the branch last held it: the newest commit in
 * `base..head` that touched it, read at that commit, or at its parent when
 * that commit is the one that removed it. Null when the branch never had it.
 *
 * This is what lets the verbatim check still run on a document captured and
 * promoted inside one branch, where the merge base has no copy to compare.
 */
export function showLastInRange(root, base, head, path) {
  let sha
  try {
    sha = execFileSync(
      'git',
      ['-c', 'core.quotePath=false', 'rev-list', '-1', `${base}..${head}`, '--', path],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    ).trim()
  } catch {
    return null
  }
  if (!sha) return null
  return showAtRef(root, sha, path) ?? showAtRef(root, `${sha}^`, path)
}

/**
 * File content at `ref:path`, or null when it did not exist there. Used by the
 * git-aware assertions to read a document as it stood at the base ref: a
 * missing path and an unresolvable ref are the same answer here, because the
 * caller only asks "what was there before".
 */
export function showAtRef(root, ref, path) {
  try {
    return execFileSync('git', ['show', `${ref}:${path}`], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
  } catch {
    return null
  }
}
