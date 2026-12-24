/**
 * A failure the person running the command can fix: a bad config, a directory
 * that is not a repository, a missing docs tree. The runners print its message
 * on one line and exit 2. Anything else keeps its stack trace, because it is a
 * bug in this package and the trace is what a report needs.
 */
export class UserError extends Error {}
