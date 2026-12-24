# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.7.1] - 2026-12-24

### Fixed

- Every command found the wrong root in a git hook that enters a package folder, when the checkout is
  a linked worktree. `check` then failed with "docs/ does not exist" on a valid tree.

### Changed

- `doctor` reports a gate that only CI runs as `warn`, not `ok`. The file cannot show whether the
  service is enabled, and four repositories had a docs job in a project whose pipelines were off.

## [1.7.0] - 2026-12-24

The five skills cover more situations, and trees that do not use the defaults.

### Added

- `advisory` takes documents and folders, and then lists every finding instead of the first 20. A path
  with no document under it exits 2.
- `docs-audit` can cover one document, a folder, or what a branch changed. A question gets a report and
  no changes. It also covers `context` and `export`.
- `docs-sort` covers new documents, through `new`.
- `docs-gate` and `docs-audit` run `doctor`, so an adopted tree whose gate nobody runs is noticed.

### Changed

- A stale index names `docs-notary gen` as the fix. The old message named a script that only vendored
  installs have.
- The skills read `docs-system.config.json` first, and work with a custom `docsDir`, custom `tiers` and
  modules. When no tier fits, they leave the document and say so.

## [1.6.0] - 2026-12-24

From a review of 1.5.2 and a survey of 26 repositories that use it.

**Upgrading.** Commands now refuse flags and arguments they used to ignore, evidence that chains
commands fails the gate, and `check` and `gen` exit 2 when the docs directory does not exist. None of
the surveyed trees changed verdict because of the first two.

### Added

- `doctor`: reports whether CI or a git hook runs the gate, whether the plugin hooks find an engine,
  whether a vendored copy is out of date, and whether `docsDir` is right. `init` ends with it.
- `mv` repairs what the move broke: links inside the document, links and frontmatter paths in other
  documents, and `docs/...` paths in tracked files outside the tree.
- Line numbers in `check --json` and `--format github`.
- `--help` for every command, and `--flag=value`.
- CI recipes for GitHub and GitLab, a merge driver for the generated index, and an upgrade path from
  vendored scripts, in the README.
- The publish workflow creates the GitHub release.

### Changed

- The vendoring instructions leave out the test files. Many of them need `cli/`, `hooks/` and
  `skills/`, so a copy that followed the old instructions had a red suite.
- `updated-drift` reports documents whose text changed after `updated`. Renames, frontmatter-only
  commits, next-day commits and commits touching 20 documents or more no longer count. On the
  surveyed trees it went from 823 documents to 92.
- `evidence-lock` is one warning per document instead of one per entry.
- Plans and tests are no longer in the npm tarball.

### Fixed

- `SECURITY.md` said no document content is ever executed. `verify` runs command evidence.
- `check --json` and `--format github` lost everything after 64 KB when piped.
- An unknown flag was ignored, so a mistyped `--base` reported a green gate that had skipped the
  history-aware rules.
- Dead links with a title or in angle brackets passed. Links in code samples were reported.
- `mv --summary` expanded `$&` in the text, and left the old text behind when the summary was folded
  over several lines.
- `mv --adopt a.md b.md` read the first path as the flag's value.
- Evidence such as `npm test && curl … | sh` passed because only the first word was checked. `verify`
  refuses to run it too.
- The plugin hooks were silent when Claude's working directory was not the repository root, and when
  the package was installed in a subdirectory.
- `gen` crashed on a module with no directory, and its READMEs failed the gate under a custom
  `moduleRoot`.
- `verifyDocs()` overwrote a lock file it could not read.
- An invalid config, a missing docs tree, or running outside a repository printed a stack trace.

## [1.5.2] - 2026-09-04

### Fixed

- Skill descriptions are under 400 characters and say only when to use the skill. Claude Code
  listed four of the five plugin skills with no description at all once theirs passed roughly 500
  characters, and a skill with no description is one an agent cannot choose. The test now caps
  the length.

## [1.5.1] - 2026-09-04

### Changed

- One name: **docs-notary**. The repository is `magnifito/docs-notary`, the npm package is
  `@puralex/docs-notary`, the CLI is `docs-notary` (`ai-doc-system` stays as an alias bin of the
  same package), and the Claude Code plugin was already `docs-notary`. Every link, the `$schema`
  URL, the marketplace line (`/plugin marketplace add magnifito/docs-notary`) and the site
  (`https://magnifito.github.io/docs-notary/`) follow. GitHub redirects the old
  `magnifito/ai-doc-system` URLs; the old Pages URL does not. `@puralex/ai-doc-system` stays on
  npm at 1.5.0 and gets no further releases. Earlier entries below keep the old names as they
  were.

## [1.5.0] - 2026-09-04

### Added

- `mv --adopt`: move a document that has no frontmatter — a stray another tool wrote under a
  path the tiering does not know — and stamp the block in the same step (`title` from the first
  heading, `kind` from the destination, forced or `--status` or `draft`, today's `updated`).
  `mv --summary "…"` sets the index line on any move.
- `docs-sort` skill: find strays (`check --json`, untracked Markdown), pick a tier by authority,
  `mv --adopt`, regenerate. Replaces `docs-write`, whose case — an agent authoring a document
  from scratch — is not what a sorting tool is for.

### Changed

- `check --base`: a move from a path under no tier into a tier is adoption, not promotion. It no
  longer demands `promoted_from` or a prose rewrite, and `mv` records no `promoted_from` for it.
- Skills corrected against the code: the gate does catch a link left pointing at a moved path
  (`docs-promote`); a case-only rename is one `git mv`; both plugin hooks need the engine in the
  host's `node_modules` and are silent on the vendored route; `docs-gate` sends a missing
  frontmatter block to `docs-sort` instead of `new`, which refuses an existing file.

## [1.4.0] - 2026-09-03

### Added

- Five skills under `skills/`, each self-contained and triggered by the situation an agent is in:
  `docs-adopt` (first-time setup and migration), `docs-write` (add or edit a document),
  `docs-promote` (promote, move, supersede), `docs-audit` (periodic judgement: advisory, verify,
  impact) and `docs-gate` (fix a red gate).
- `scripts/skills.test.mjs`: a test that keeps the skill set structurally honest — every
  `skills/<name>/SKILL.md` exists, the root `SKILL.md` is gone, and no skill references the old
  single-file section numbering.

### Changed

- The root `SKILL.md` is gone; Claude Code ignores it once a `skills/` directory exists.
- `${CLAUDE_SKILL_DIR}` replaced by `${CLAUDE_PLUGIN_ROOT}` throughout hooks and skill text.

### Removed

- `SKILL.md` from the npm `files` list; `skills/` ships instead.

## [1.3.0] - 2026-09-03

### Added

- Every gate and advisory finding now carries a rule id — `frontmatter`, `required`,
  `vocabulary`, `date`, `path`, `basename`, `link`, `implements`, `superseded`,
  `evidence`, `evidence-lock`, `changes`, `source-url`, `summary`, `index`,
  `transition`, `promoted-verbatim`, `shipped-code`, `upstream`, `review`, and the
  advisory-only `updated-drift`, `code-pointer`, `verification-drift` — and a `rules`
  block in `docs-system.config.json` re-severities any of them to `error`, `warn` or
  `off`.
- Frontmatter fields `summary` (the one line the index shows), `source_url` (the
  upstream a document was read from), `review_by` (a date the gate warns past) and
  `promoted_from` (the document a promotion came from).
- Commands `new`, `mv`, `impact`, `verify`, `context` and `export`. `new` writes a
  gate-clean document (`--title`, `--summary`, `--status`); `mv` does git mv plus
  restamp plus regenerate (`--status`), and restamps `updated` to today — a promotion
  is a substantive change and the prose rewrite that follows it is mandatory; `impact` lists the documents whose claims
  cover the changed paths (`--base`, `--json`); `verify` runs command evidence and
  hashes path evidence (`--only`, `--stamp`); `context` prints selected documents
  behind an authority banner within a budget (`--kind`, `--status`, `--module`,
  `--max-chars`, plus document paths), and `export` is the same selection as one
  JSON record per heading (`--jsonl`).
- `check --json` (a machine-readable report), `check --format github` (workflow
  commands that annotate a pull request) and `check --base <ref>`, which adds the
  two history-aware assertions — `transition` and `promoted-verbatim` — over the
  documents the branch changed since it forked.
- `by_code` in `docs/index.json`: a reverse map from a repository path to the
  documents whose `code:` or `evidence:` name it.
- Claude Code plugin hooks (`hooks/hooks.json`): a `Read` hook that reminds an agent
  what authority a reference document carries, and a `Write|Edit|MultiEdit` hook that
  reports gate errors and warnings on the document just edited.
- A JSON schema for the config (`schema/docs-system.config.schema.json`), so an editor
  completes and validates `docs-system.config.json` from its `$schema` key.
- `evidenceRunners` — the closed set of command names an `evidence:` entry may start
  with, so free prose stays rejected while a project's own runner can be added.
- Array settings extend rather than replace with a `+` suffix: `evidenceRunners+`,
  `referenceScanExclude+` and `sentinels+` append to the shipped defaults, so an
  upgrade's new entries still arrive.
- `docs/evidence-lock.json`, written by `verify`: the hash of every path evidence
  entry at the moment it was verified, which the gate later compares to warn on drift.
- `docs:impact` in the scripts `init` wires into the host `package.json`.
- An ADR under docs/engineering/adr/ recording why `kind` is stored in frontmatter as
  well as derived from the path.

### Changed

- The Claude Code plugin is now named `docs-notary`: install with
  `/plugin install docs-notary@magnifito`. Anyone who installed `ai-doc-system@magnifito`
  reinstalls once. The npm package `@puralex/ai-doc-system` and the `ai-doc-system` command are
  unchanged.
- Upgrade step: run `ai-doc-system gen` once after upgrading — `index.json` gains `by_code`
  and `INDEX.md` a Summary column, and the `index` rule compares bytes.
- `docs/INDEX.md` gains a Summary column.
- The advisory pass reads the history in one git walk instead of one per document.
- `docs-system.config.json` may use `+` keys; setting both `key` and `key+` is an
  error rather than a silent key-order decision.
- `cli/cli.mjs` strips the command word before delegating, so a script invoked
  through the CLI sees exactly the arguments direct invocation gives it.
- `context` and `export` reject a positional that is not a `.md` document, and an
  unknown flag or a flag missing its value, with exit 2 — a filter that quietly
  disappeared used to dump the whole tree.

### Fixed

- URLs in tracked files no longer trip the tracked-reference scan: a
  `https://…/docs/x.md` link is stripped before the scan looks for repository paths.
- Impossible dates (`2026-02-30`) are rejected; the check is calendar-aware, not a
  shape match.
- `implements`, `superseded_by` and `evidence` resolve case-exactly, so a reference
  that only works on a case-insensitive filesystem fails everywhere.
- `status: shipped` without a `code:` pointing at the implementation is reported
  (a warning — a blocking rule would invite placeholder paths).

## [1.2.0] - 2026-08-27

### Added

- `ai-doc-system init` — greenfield setup in one command: writes the `docs/README.md` contract,
  wires `lint:docs` / `lint:docs:advisory` / `gen:docs-index` into the host `package.json` without
  clobbering existing scripts, and generates the index so `check` passes immediately. Idempotent.
- Claude Code plugin packaging: `.claude-plugin/plugin.json` and a self-hosted marketplace
  (`/plugin marketplace add magnifito/docs-notary`).
- npm provenance attestation on published packages.
- CI: pack-smoke job installs the packed tarball into a fresh fixture repo and runs the CLI from
  `node_modules`; test matrix covers Node 20/22/24 on Linux and Node 20 on macOS and Windows.

### Changed

- Package entry point moved from `bin/cli.mjs` to `cli/cli.mjs` (`bin/` is a reserved directory
  for Claude Code plugins). The `ai-doc-system` command is unchanged.

## [1.1.0] - 2026-08-27

### Added

- npm packaging as `@puralex/ai-doc-system` with the `ai-doc-system` CLI
  (`check`, `advisory`, `gen`, `fix`, `migrate`).
- Advisory results append to `GITHUB_STEP_SUMMARY` when set.
- CI across ubuntu, macos and windows; the repo dogfoods its own gate.
- Apache-2.0 license.

### Fixed

- Windows: CRLF-tolerant index freshness compare, plus `.gitattributes` forcing LF.
- Windows: direct-run detection via `pathToFileURL` instead of string comparison.
- `fix-docs-frontmatter.mjs` patches raw frontmatter lines instead of re-rendering, preserving
  nested keys byte-for-byte.
- `migrate-docs.mjs` stamps `kind` and `module` from the destination path, so migrated trees pass
  the gate without a second pass.

## [1.0.0] - 2026-08-25

### Added

- Docs tiered by authority (`reference/`, `product/`, `engineering/`, `plans/`, `archive/`) with
  validated YAML frontmatter and a closed status vocabulary.
- Generated `docs/INDEX.md` and `docs/index.json`.
- Blocking gate `check-docs.mjs` (nine assertions) and non-blocking advisory checks.
- One-shot migration with reference rewriting; per-project `docs-system.config.json`.
- Optional module axis with `state` / `todo` kinds (`evidence` / `changes` validation).
- `SKILL.md` agent procedure.

[1.7.1]: https://github.com/magnifito/docs-notary/compare/v1.7.0...v1.7.1
[1.7.0]: https://github.com/magnifito/docs-notary/compare/v1.6.0...v1.7.0
[1.6.0]: https://github.com/magnifito/docs-notary/compare/v1.5.2...v1.6.0
[1.5.2]: https://github.com/magnifito/docs-notary/compare/v1.5.1...v1.5.2
[1.5.1]: https://github.com/magnifito/docs-notary/compare/v1.5.0...v1.5.1
[1.5.0]: https://github.com/magnifito/docs-notary/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/magnifito/docs-notary/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/magnifito/docs-notary/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/magnifito/docs-notary/compare/v1.1.0...v1.2.0
[1.1.0]: https://github.com/magnifito/docs-notary/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/magnifito/docs-notary/releases/tag/v1.0.0
