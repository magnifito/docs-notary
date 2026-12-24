---
title: Technical debt and improvement backlog
summary: Open defects and improvements; closed items are in the changelog.
kind: plan
status: active
updated: 2026-12-24
---

# Technical debt and improvement backlog

What is still open. Numbers are kept from the original list so older references resolve; items 1 to
14 closed in 1.3.0 to 1.5.0, and 15, 16, 20, 22, 23 and 24 closed in 1.6.0.

17. **A test asserting the README and design rule tables against `RULES`.** Both tables list every
    rule id and its default severity by hand, and both will drift the first time a rule is added.
    The gate already has a test that every id it emits is a key of `RULES`; this is the other half.
18. **Advisory positive-path tests.** `verification-drift` and the `DRIFT_CAP`
    truncation are only covered by their "nothing to report" branch. Each needs a fixture that
    actually trips it. `updated-drift` has them since 1.6.0.
19. **Fixture git hygiene.** The git fixtures inherit the developer's global git configuration —
    `init.defaultBranch`, `commit.gpgsign`, hooks. Setting `GIT_CONFIG_GLOBAL` (and
    `GIT_CONFIG_SYSTEM`) to `os.devNull` for every fixture makes the suite independent of the
    machine it runs on.
21. **`promoted-verbatim` compares only the origin's newest revision within the branch.** When a
    branch creates the origin, edits it, then promotes it, a promoted body identical to the FIRST
    revision passes. `showLastInRange` in `scripts/docs-fs.mjs` should yield every revision of the
    origin in `base..HEAD`, or the revision at the promoting commit's parent.
25. **Five site audit findings with no upstream fix.** `astro` depends on `svgo`, which depends on
    vulnerable `css-what` and `domutils`. npm offers only a downgrade to Astro 5. Exposure is low:
    they parse this repository's own SVG files at build time. Re-run `npm audit` in `site/` when
    Dependabot next bumps Astro.
