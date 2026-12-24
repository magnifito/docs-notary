/**
 * Markdown links: where they are in a body, what they point at, and how to
 * rewrite them when a document moves. The gate and `mv` share this file, so
 * `mv` rewrites exactly the links the gate would report as dead.
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join, posix } from 'node:path'
import { parseFrontmatter } from './docs-frontmatter.mjs'
import { listDocs } from './docs-fs.mjs'

const blank = (text) => text.replace(/[^\n]/g, ' ')

/**
 * The body with code replaced by spaces, same length, so an offset found here
 * is an offset in the original. A link inside a code sample is an example, not
 * a claim about this tree. A fence closes on the same character, at least as
 * long as the one that opened it; an unclosed one runs to the end, as in
 * CommonMark.
 */
export function maskCode(body) {
  let fence = null
  const lines = body.split('\n').map((line) => {
    const marker = line.match(/^\s*(`{3,}|~{3,})(.*)$/)
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && marker[2].trim() === '') fence = null
      return blank(line)
    }
    // A backtick in the info string means this is inline code, not a fence.
    if (marker && !(marker[1][0] === '`' && marker[2].includes('`'))) {
      fence = marker[1]
      return blank(line)
    }
    return line.replace(/(?<!`)(`+)(?!`)(.+?)(?<!`)\1(?!`)/g, blank)
  })
  return lines.join('\n')
}

/**
 * Every link destination in a body: inline `[x](target "title")`, with or
 * without angle brackets, and reference definitions `[ref]: target`. `start`
 * and `end` delimit the path half only, so the fragment and title survive a
 * rewrite.
 *
 * @returns {{target: string, start: number, end: number}[]}
 */
export function links(body) {
  const text = maskCode(body)
  const out = []
  const collect = (pattern) => {
    for (const match of text.matchAll(pattern)) {
      const raw = match[2]
      const angled = raw.startsWith('<')
      const target = (angled ? raw.slice(1, -1) : raw).split('#')[0]
      const start = match.index + match[1].length + (angled ? 1 : 0)
      if (target) out.push({ target, start, end: start + target.length })
    }
  }
  collect(/(\]\(\s*)(<[^>\n]*>|[^\s()<][^\s)]*)(?=(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\))/g)
  collect(/^( {0,3}\[[^\]\n]+\]:[ \t]+)(<[^>\n]*>|\S+)/gm)
  return out.sort((a, b) => a.start - b.start)
}

/** True for a target that names a file in this checkout rather than a URL or a site path. */
function isLocal(target) {
  return !/^([a-z][a-z0-9+.-]*:|\/)/i.test(target)
}

/** The repo-relative path a link in `path` names. `<docsDir>/...` is root-relative. */
export function resolveLink(config, path, target) {
  if (target.startsWith(`${config.docsDir}/`)) return posix.normalize(target)
  return posix.normalize(posix.join(posix.dirname(path), target))
}

/** Local links to `.md` files, the ones the gate checks, with the path each resolves to. */
export function documentLinks(config, path, body) {
  return links(body)
    .filter(({ target }) => target.endsWith('.md') && isLocal(target))
    .map((link) => ({ ...link, resolved: resolveLink(config, path, link.target) }))
}

/** Replace the target of each link `next` returns a string for. */
function replaceTargets(body, next) {
  let out = ''
  let at = 0
  for (const link of links(body)) {
    const target = isLocal(link.target) ? next(link.target) : null
    if (target === null) continue
    out += body.slice(at, link.start) + target
    at = link.end
  }
  return out + body.slice(at)
}

/**
 * The body with every local link written as the path it resolves to. Two copies
 * of one document in different directories compare equal in this form even after
 * `mv` rewrote the relative links, which is what keeps the verbatim-promotion
 * check honest.
 */
export function canonicalBody(config, path, body) {
  return replaceTargets(body, (target) => resolveLink(config, path, target)).trim()
}

/** A link target from the document at `path` to `target`, both repo-relative. */
function relativeLink(path, target) {
  return posix.relative(posix.dirname(path), target)
}

/** The text of `from` as a whole path: not the tail of a longer path or of a URL. */
function pathPattern(from) {
  return new RegExp(`(?<![\\w./-])((?:\\./)?)${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'g')
}

/**
 * Repair every reference that moving `from` to `to` broke. Call it after the
 * move. Three places hold references the gate checks:
 *
 *   - relative links inside the moved document, whose base directory changed
 *   - links and frontmatter paths in the other documents that named it
 *   - `<docsDir>/...` paths in tracked files outside the docs tree
 *
 * `promoted_from` is history and is never rewritten. Prose that mentions the
 * old path without linking to it is left alone for the same reason.
 *
 * @returns {string[]} the files rewritten, without the moved document itself
 */
export function rewriteReferences(root, config, from, to) {
  const changed = []
  const pattern = pathPattern(from)
  for (const path of listDocs(root, config)) {
    const file = join(root, path)
    const source = readFileSync(file, 'utf8')
    const { body, raw, present } = parseFrontmatter(source)
    const nextBody = replaceTargets(body, (target) => {
      const rooted = target.startsWith(`${config.docsDir}/`)
      // Links in the moved document were written relative to its old directory.
      const resolved = resolveLink(config, path === to ? from : path, target)
      if (resolved === from) return rooted ? to : relativeLink(path, to)
      if (path !== to || rooted || !existsSync(join(root, resolved))) return null
      return relativeLink(path, resolved) + (target.endsWith('/') ? '/' : '')
    })
    const nextRaw = raw
      .split('\n')
      .map((line) => (line.startsWith('promoted_from:') ? line : line.replace(pattern, (_, dot) => dot + to)))
      .join('\n')
    if (nextBody === body && nextRaw === raw) continue
    const head = source.slice(0, source.length - body.length)
    // A function replacement: a path may hold `$`, which a string would expand.
    writeFileSync(file, (present ? head.replace(raw, () => nextRaw) : head) + nextBody)
    if (path !== to) changed.push(path)
  }
  for (const path of trackedFilesNaming(root, config, from)) {
    const file = join(root, path)
    if (!existsSync(file)) continue
    const source = readFileSync(file, 'utf8')
    const next = source.replace(pattern, (_, dot) => dot + to)
    if (next === source) continue
    writeFileSync(file, next)
    changed.push(path)
  }
  return changed
}

/** Tracked files outside the docs tree whose text contains `needle`. */
function trackedFilesNaming(root, config, needle) {
  try {
    return execFileSync(
      'git',
      [
        '-c', 'core.quotePath=false', 'grep', '-IlF', '-e', needle, '--', '.',
        `:(exclude)${config.docsDir}`,
        ...config.referenceScanExclude.map((path) => `:(exclude)${path}`),
      ],
      { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    ).split('\n').filter(Boolean)
  } catch (error) {
    // 1 is "no match"; outside a repository there are no tracked files at all.
    if (error.status === 1 || `${error.stderr}`.includes('not a git repository')) return []
    throw error
  }
}
