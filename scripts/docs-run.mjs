/** Shared entry-point helpers for scripts that are both importable and executable. */
import { pathToFileURL } from 'node:url'
import { UserError } from './docs-errors.mjs'

/**
 * True when the module at `moduleUrl` is the script Node was asked to run.
 * String comparison against `file://${argv[1]}` is not enough: on Windows
 * `argv[1]` is a drive-letter path whose URL form differs, so the guard would
 * never fire and the CLI tests would pass everywhere except where they run.
 */
export function runDirect(moduleUrl) {
  return Boolean(process.argv[1]) && moduleUrl === pathToFileURL(process.argv[1]).href
}

/**
 * Run a command's `main`, turning a `UserError` into one line and exit 2.
 *
 * `main` reports its verdict through `process.exitCode`, never by calling
 * `process.exit` after printing: on a pipe stdout is asynchronous, and exiting
 * drops whatever has not been flushed. That cut `check --json` at 64 KB.
 */
export async function runMain(main) {
  try {
    await main()
  } catch (error) {
    if (!(error instanceof UserError)) throw error
    console.error(`docs-notary: ${error.message}`)
    process.exitCode = 2
  }
}
