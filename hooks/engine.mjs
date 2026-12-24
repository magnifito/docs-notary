/**
 * Where the ENGINE — the `scripts/` half of this package — lives, as seen from
 * a plugin hook.
 *
 * A Claude Code plugin install is a bare git checkout: `npm install` never runs
 * in it, so the plugin's own `scripts/` cannot resolve `yaml` and a hook that
 * imported them statically would die with a module-resolution error BEFORE its
 * own `try` block could swallow it — a stack trace on every Read and Write.
 *
 * The plugin is therefore a shim. The engine that runs is the one the HOST
 * repository installed (`node_modules/@puralex/docs-notary`), which is also
 * the version its gate runs, so a hook can never report rules the repository
 * itself does not enforce. The plugin's own copy is the fallback, and only in a
 * checkout where `yaml` actually resolves — a development clone. When neither
 * is available the hook has nothing to run and says nothing.
 *
 * Only `node:` builtins are imported here, so loading this module can never be
 * the thing that fails.
 */
import { existsSync, readdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const PACKAGE = '@puralex/docs-notary'

/** The plugin's own root — this file is `<root>/hooks/engine.mjs`. */
const PLUGIN_ROOT = dirname(dirname(fileURLToPath(import.meta.url)))

/** The nearest directory at or above `start` holding `.git` (a file in a worktree), or null. */
function gitRoot(start) {
  for (let dir = start; ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.git'))) return dir
    if (dirname(dir) === dir) return null
  }
}

/** The engine installed in `dir`, or in any `node_modules` above it. */
function installedFor(dir) {
  try {
    // Resolution is based on the `package.json` rather than its directory,
    // because `createRequire` treats its argument as a FILE and starts the
    // node_modules walk at the containing directory.
    return dirname(createRequire(join(dir, 'package.json')).resolve(`${PACKAGE}/package.json`))
  } catch {
    return null
  }
}

/**
 * The engine the repository at `root` installed, or null. The package is often
 * not at the root: a repository with its docs at the top and its app in `web/`
 * installs it there. So after the root, look in the directories between the
 * document and the root, then in the root's direct children.
 *
 * @param {string} root the git root
 * @param {string} [from] the directory of the document in hand
 * @returns {string|null}
 */
export function hostEngine(root, from = root) {
  const dirs = [root]
  for (let dir = from; dir !== root && dir.startsWith(root) && dirname(dir) !== dir; dir = dirname(dir)) dirs.push(dir)
  try {
    for (const entry of readdirSync(root, { withFileTypes: true })) {
      if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules') dirs.push(join(root, entry.name))
    }
  } catch {
    // An unreadable root leaves only the directories already listed.
  }
  for (const dir of dirs) {
    const engine = installedFor(dir)
    if (engine) return engine
  }
  return null
}

/**
 * What a hook needs to know about the file in its payload: the repository the
 * FILE is in, the file's path inside it, and the engine to run. `cwd` is only
 * where Claude happens to be, which may be a subdirectory, so it decides the
 * root only when the file is in no repository.
 *
 * @returns {{root: string, full: string, rel: string, engine: string}|null}
 */
export function locate(payload) {
  const file = payload.tool_input?.file_path
  if (!file || !`${file}`.endsWith('.md')) return null
  const cwd = payload.cwd ?? process.cwd()
  const full = isAbsolute(file) ? file : join(cwd, file)
  const root = gitRoot(dirname(full)) ?? cwd
  const engine = hostEngine(root, dirname(full)) ?? ownEngine()
  if (!engine) return null
  return { root, full, rel: relative(root, full).split(/[\\/]/).join('/'), engine }
}

/** The plugin's own copy, usable only where its dependency resolves. */
function ownEngine() {
  try {
    createRequire(import.meta.url).resolve('yaml')
    return PLUGIN_ROOT
  } catch {
    return null
  }
}

/**
 * Import one engine module by its package-relative path. A file URL, not a
 * path: a bare Windows path is not a valid dynamic-import specifier.
 */
export function importEngine(engine, relativePath) {
  return import(pathToFileURL(join(engine, relativePath)).href)
}
