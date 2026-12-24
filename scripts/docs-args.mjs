/**
 * The one reader for command-line arguments.
 *
 * Every command declares the flags it knows, and anything else is refused. The
 * commands used to look their flags up by name and ignore the rest, so
 * `check --bsae origin/main` skipped the history-aware rules and printed OK: a
 * green gate that checked less than it was asked to.
 *
 * A value flag that is present must have a value. `--base --json` is the same
 * mistake as a trailing `--base`, so a next token starting with `--` is refused
 * rather than swallowed. A single dash is allowed: `--title "-1 experiment"` is
 * free text, not a flag. `--flag=value` works too.
 */

/** The command line does not parse. `readArgs` turns this into an exit-2 usage error. */
export class UsageError extends Error {}

/**
 * @param {string[]} args the command's own arguments, without the command word
 * @param {{values?: string[], booleans?: string[], paths?: number, folders?: boolean}} spec flag
 *   names with their dashes, how many `.md` positionals the command takes, and
 *   whether a positional may be a folder instead
 * @returns {{flags: Record<string, string|boolean|undefined>, paths: string[], help: boolean}}
 * @throws {UsageError}
 */
export function parseArgs(args, { values = [], booleans = [], paths: maxPaths = 0, folders = false } = {}) {
  const flags = {}
  const paths = []
  if (args.includes('--help') || args.includes('-h')) return { flags, paths, help: true }
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (!arg.startsWith('--')) {
      if (maxPaths === 0) throw new UsageError(`unexpected argument ${arg}`)
      if (!folders && !arg.endsWith('.md')) throw new UsageError(`not a document path ${arg}`)
      if (paths.length === maxPaths) throw new UsageError(`unexpected argument ${arg}`)
      paths.push(arg)
      continue
    }
    const equals = arg.indexOf('=')
    const name = equals === -1 ? arg : arg.slice(0, equals)
    if (booleans.includes(name)) {
      if (equals !== -1) throw new UsageError(`${name} takes no value`)
      flags[name] = true
    } else if (values.includes(name)) {
      const value = equals === -1 ? args[index + 1] : arg.slice(equals + 1)
      if (value === undefined || (equals === -1 && value.startsWith('--'))) throw new UsageError(`${name} needs a value`)
      flags[name] = value
      if (equals === -1) index += 1
    } else {
      throw new UsageError(`unknown flag ${name}`)
    }
  }
  return { flags, paths, help: false }
}

/**
 * `parseArgs` for a command's `main`: prints usage and exits 0 for `--help`,
 * prints the mistake and the usage and exits 2 for a command line it cannot
 * read. Exiting here is safe because nothing has been written to stdout yet
 * except the short usage text.
 *
 * The error is plain text on stderr even under `--json`: a caller that cannot
 * parse its own command line has no output contract yet.
 */
export function readArgs(command, usage, spec) {
  try {
    const { flags, paths, help } = parseArgs(process.argv.slice(2), spec)
    if (help) {
      console.log(`usage: docs-notary ${usage}`)
      process.exit(0)
    }
    return { flags, paths }
  } catch (error) {
    if (!(error instanceof UsageError)) throw error
    console.error(`${command}: ${error.message}\nusage: docs-notary ${usage}`)
    process.exit(2)
  }
}
