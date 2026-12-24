---
name: docs-audit
description: Use when a repository with a generated docs index needs judgement about what its documents still claim — a docs review of the tree, a folder, one document or a branch, "are these docs stale", a plan that says it is done, a review_by date that passed — or when documents must be handed to another agent or a RAG store. Not for sorting (docs-sort), moving (docs-promote) or a red gate (docs-gate).
---

# Audit the documents

The gate proves the tree is well-formed. It cannot prove a document is true. This skill is the
part that needs a reader: run the reports, then decide, document by document.

**Read `docs-system.config.json` at the repository root first.** If it exists, its `docsDir` replaces
`docs/` and its `tiers` (`[path prefix, kind]` pairs) replace the default paths used below; a key
ending in `+` extends the default list instead. No file means the defaults apply.

## 1. Settle the scope and the mode

**Scope.** Audit what was asked about, not the whole tree by habit.

| Asked about | Run |
|---|---|
| The whole tree | The three reports below. |
| A folder or a document | `docs-notary advisory <path>…`, and from `check --json` keep the entries whose `file` is under it. |
| What a branch changed | `impact --base <ref>` for documents whose claims it touched, plus `git diff --name-only --diff-filter=d <ref>...HEAD -- '<docsDir>/*.md'` for documents it edited. Pass both lists to `advisory`. If both are empty, say so and stop. |

`advisory` takes paths since 1.7.0. An older engine answers `unexpected argument`: run it bare and keep
the lines in scope, knowing that it prints only the first 20 per rule.

**Mode.** A question ("are these stale?", "what is out of date?") gets a report and no changes. Then
do not edit, do not run `gen`, and do not run `verify`: it writes `evidence-lock.json` even without
`--stamp`, and it executes commands. Name the documents that need it instead. A request to fix, clean
up or refresh means sections 2 to 6 in full.

## 2. Run the reports

```bash
docs-notary doctor                   # since 1.6.0: does anything run the gate at all?
docs-notary advisory                 # updated-drift, code-pointer, verification-drift
docs-notary check                    # warnings: shipped-code, upstream, review, evidence-lock
docs-notary impact --base <ref>      # documents whose claims cover the paths a change touched
```

Run these as `npx docs-notary …` (npm install) or `node scripts/<script>.mjs` (vendored — the script names differ from the command names: `check` is `check-docs.mjs`, `new` is `new-doc.mjs`, `mv` is `mv-doc.mjs`, `gen` is `gen-docs-index.mjs`); a bare
`docs-notary` is on PATH only inside an npm script. Use the
project's own install, not the scripts in this plugin: the versions can differ.

`advisory` and `impact` never block; `check` blocks only on its errors — the four warnings named
above print and exit 0 either way. `advisory`'s headline for each rule carries the id, with the
documents it found indented below; `check`'s lines each carry their own id; `impact`'s lines carry
no id at all. Group the output by document before deciding; one file often trips three rules for
one cause.

## 3. Verify before you believe

Before claiming a state document is current, run its evidence:

```bash
docs-notary verify --only docs/<tier>/<name>.md --stamp
```

It runs the document's command evidence, hashes its path evidence into `<docsDir>/evidence-lock.json`,
and stamps `verified_on` only where everything passed — a date you can defend instead of one you
typed. It skips a document with no `evidence:` list entirely, so it can never clear
`verification-drift` on one that has `code:` but no evidence — add an `evidence:` entry, or move
`verified_on` only after checking the code by hand. It is the only
command that executes anything written in a document: the gate never runs it, the edit hook never
runs it, and `docs-notary init` wires no script to it — a consumer's CI runs it only if someone
adds that step by hand (this tool's own CI does, as a smoke test on the installed package). Invoke
it deliberately, and **read the evidence lines of an untrusted document first**. Never run `verify`
on a branch you have not read.

## 4. Decide, per document

| The report says | Do |
|---|---|
| `updated-drift`: the document's text changed after its `updated:` date | Read the diff since that date. Bump `updated` if the edit was substantive; a typo fix does not need a new date. |
| `code-pointer`: a `code:` path is gone | Find the new path and fix it, or remove the claim. A `shipped` document with no `code:` is an opinion. |
| `verification-drift`: on a `kind: state` document, the `code:` path was committed after `verified_on` (the default tiers produce no `state` kind) | Re-run `verify --only … --stamp`. If it fails, the document is wrong, not the lock. |
| `evidence-lock`: path evidence changed since `verify` hashed it | Read why it moved, then re-run `verify --only … --stamp`. If unrelated edits keep tripping it, cite the lines that carry the claim (`src/a.ts:10-24`) instead of the whole file. |
| `review` (`review_by` in the past) | Re-verify the claim. Move the date only after the check, never before. |
| `upstream` (`implements` target moved on) | Read the target's change. Update this document or record why it does not apply. |
| `shipped-code` | Add `code:` with a real path, or the status is `active`, not `shipped`. |
| A plan says "done" with untaken steps | It is a live backlog. Keep `active`. |
| A plan is done and its work shipped | `status: shipped` with `code:` and `evidence:`; else keep `active` and say what is missing. |
| A document's first line says SUPERSEDED | docs-promote: supersede and archive. |
| Two documents make the same claim | Keep the higher tier. Supersede the other (docs-promote). |

Never stamp `shipped` on the strength of a plan's own prose. Never delete a document to make a
report shorter — tier it or archive it, unless the user answered "yes" to deletion when the system
was adopted.

## 5. Report to the user

Start with `doctor`'s `gate` line if it is not `ok`: a tree nobody checks drifts again. Then list what you changed, what you verified and how, and the claims nobody could check with their
cost to check. A claim you could not verify stays unverified in the frontmatter — a `verified_on`
you did not earn is worse than none.

## 6. Before you finish

After changes only; a report leaves the tree as it was.

```bash
docs-notary gen
docs-notary check     # every restamp must still pass the gate
```

## Handing documents to another reader

A pasted document loses its path, and with it its authority. These keep it:

```bash
docs-notary context --kind <kinds> --status active --max-chars 40000   # for a prompt, with an AUTHORITY line each
docs-notary export --status shipped > docs.jsonl                       # one record per heading, for a RAG store
```

Both also take document paths, and `--module`. `--max-chars` drops whole documents, so compare what
came out with what you meant to send. For something to build from, select `active`, never `reference`.
