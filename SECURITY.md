# Security Policy

## Supported versions

Only the latest published version of `@puralex/docs-notary` receives security fixes.

## Reporting a vulnerability

Report vulnerabilities privately via
[GitHub security advisories](https://github.com/magnifito/docs-notary/security/advisories/new).
Do not open a public issue for a security problem.

You can expect an acknowledgement within a week. Fixes ship as a patch release with a changelog
entry crediting the reporter (unless you prefer otherwise).

## Scope notes

The scripts read and write files inside the repository they run in and shell out to `git` for
tracked-file listings. They make no network requests of their own.

One command executes document content: `verify` runs the command-form `evidence` entries of the
documents it is pointed at, through the shell. That is its purpose, so an evidence line that does
harm when someone runs `verify` on an untrusted branch is not a vulnerability. Document content that
gets executed by anything else — `check`, the hooks, any other command — is.

The other plausible class is path handling (a crafted frontmatter value or link escaping the repo
root). Reports in both areas are especially welcome.
