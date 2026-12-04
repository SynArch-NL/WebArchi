# Commit summary: the review fixes of the documents' status and their check (#292)

## Scope

The own review of pull request #342 (issue #292), round 1, at head `ad3a7fc`: reviewers per angle (correctness and scope, tests, the documents' truth, the agreements), then a refutation of every finding. 14 findings survived, one medium and thirteen low; 3 candidates were refuted. All 14 are fixed in this commit; of finding 2 the part on root-level files stays, as a documented rule.

## Findings

1. **The validation said the `changes` job's new steps run once the pull request is ready** (low, `commit-summary-292-status-as-today.md`). Held: this pull request changes code, so the three steps are skipped on it. The sentence now says that they first run on a pull request that changes documentation only; the body of the pull request says the same. As a stand-in, the job's commands ran in a fresh clone of the branch without the dependencies (Validation).
2. **Renaming or removing a top-level folder left every reference to it unchecked** (low, `scripts/lib/doc-paths.mjs`). Held for every top-level folder but `apps/` and `packages/`, which the layout check guards. `TOP_LEVEL_FOLDERS` in `scripts/lib/doc-paths.mjs` lists the repository's top-level folders, and `scripts/check-docs.mjs` takes them together with those of the tree, so a path below a folder that is gone is reported; a test holds every top-level folder of the checkout in the list. Stays: a root-level file without a slash (`.nvmrc`) is no path for the check, as `docs/testing.md` says; taking single names would bring false alarms on spans like `main` or `pnpm`.
3. **The "branch" exemption reached past an opening parenthesis** (low, `scripts/lib/doc-paths.mjs`). Held: "follow that branch (`docs/testing.md`" in agreements §10 was never checked. The word before a span is now taken past white space only; the test has the parenthesis after the word, and the report test a missing path there.
4. **Agreements §9 gave `git diff --check` alone as the minimum check of a documentation change** (low, outside the diff). Held: it now names `pnpm docs:check` as well, as `docs/testing.md` does. §11's list of the `checks` job's steps stays with #309, as before.
5. **The rewrite of the development plan was sent to step 6 of #333, which does not hold it** (medium). Held: #333 lists the plan with #292, whose acceptance criteria do not hold a rewrite, and no open issue had it. The rewrite is now **#346** (label `finding`, milestone "Quality review 2026-12"), #333 has a comment that points to it, and the earlier commit summary and the pull request's body name #346.
6. **The performance plan's status line called phase F carried out while #75 was open** (low). Held: #75, phase F's issue, was split into #245 to #249, which are all closed. #75 is closed with a comment that lists its parts, and the status line names it.
7. **The Docker README said HealthyData's #37, #39, and #45 were not merged** (low, `infra/docker/README.md`). Held: all three are on HealthyData's `main` (2026-10-24 and 2026-10-28), and the copies in `infra/docker/pki/` are byte for byte its files. The three "until … is merged" clauses now say that `main` has the same files since then.
8. **The README said `pnpm check` checks "the paths they name"** (low). Held: only paths in backticks are checked. The README and the two comments of the `changes` job in `.github/workflows/ci.yml` now say "in backticks", and `docs/testing.md` says that the target of a Markdown link is not checked.
9. **The HealthyData plan quoted HealthyData's old `pki.md` but linked it at `main`** (low). Held: HealthyData removed the quoted sentence on 2026-10-24. The link is at `4e19c1b`, the commit that W5c names, which holds it (checked through the GitHub API).
10. **The end-user plan's section 2.9 said "designed now, built later"** (low). Held for the wording. The heading is "Single sign-on (iteration 20b)", and the provider's item says that the user chose Microsoft Entra ID on 2026-11-12 (decision 10.1). The development plan's iteration 20 keeps "designed now" in its record of the deviations of 2026-10-29, which is true of that day.
11. **Nothing tested `scripts/check-docs.mjs` itself** (low). Held. `scripts/lib/check-docs.test.mjs` starts the script with Node in a small repository of its own (Git without the user's or the system's configuration) and judges its exit status and output: a tree that matches, a missing path, a layout list that misses a folder, a removed top-level folder, an ignored build folder, and the commit summaries left out. As the script is copied there without `node_modules`, the test also holds it to Node's built-ins.
12. **The test of the checks job compared only the `run` strings** (low, `scripts/lib/ci-workflow.test.mjs`). Held: every command step of `pnpm check` in the `checks` job must now have no `if` and no `continue-on-error`.
13. **An ignored build folder named without its slash was a false alarm in CI** (low). Held: `git check-ignore` matches a pattern for folders only (`dist/`) against an absent path only with its slash. `missingPaths` asks Git about a path both with and without the slash, and skips it when either is ignored.
14. **The ellipsis `…` was not taken as a placeholder** (low, `scripts/lib/doc-paths.mjs`). Held: `…` now makes a span no path, like `...`.

## Changes

- `scripts/lib/doc-paths.mjs`: `TOP_LEVEL_FOLDERS`; the word before a span past white space only; `…` among the placeholders; a missing path asked of Git with and without its slash; the module's header.
- `scripts/check-docs.mjs`: the top-level folders of the list and of the tree.
- `scripts/lib/check-docs.test.mjs` (new, 6 tests); `scripts/lib/doc-paths.test.mjs` (the parenthesis, the ellipsis, a missing path after "branch (", a build folder without its slash, the top-level folders of the checkout); `scripts/lib/ci-workflow.test.mjs` (no `if` and no `continue-on-error` on the checks job's commands).
- `.github/workflows/ci.yml`: two comments ("in backticks"); no step changes.
- `docs/testing.md`: the check's rules (the fixed top-level folders, the elision, a build folder with or without its slash, the span right after "branch", the target of a Markdown link) and the script's test.
- `README.md`, `docs/development-agreements.md` §9, `docs/performance-plan.md`, `infra/docker/README.md`, `docs/healthydata-authentication-plan.md`, and `docs/end-user-authentication-plan.md` as the findings say.
- `docs/commit-summaries/commit-summary-292-status-as-today.md`: the two statements of findings 1 and 5, which were factually incorrect, corrected with a note.
- On GitHub: #75 closed, #346 opened, a comment on #333.

## Tests

Shown to fail without the fix, then restored (`git diff` equal before and after): with `scripts/lib/doc-paths.mjs` and `scripts/check-docs.mjs` of `ad3a7fc`, 7 of the 23 tests of `doc-paths.test.mjs` and `check-docs.test.mjs` fail (the word before a span, the ellipsis, the top-level folders, the report and the question to Git, the removed top-level folder, the build folder without its slash). With the script's exit condition `missing.length > 0 && layout.length > 0`, three of the script's tests fail; with `continue-on-error: true` on the step `pnpm docs:check`, the test of the checks job fails.

## Validation

- `pnpm check` passed: the generator checks, typecheck, lint, formatting, `pnpm docs:check` (61 Markdown files, two layout lists), the architecture rules, 3415 unit tests with 2 skipped, and the 20 performance tests.
- The targeted tests `pnpm vitest run scripts/lib/doc-paths.test.mjs scripts/lib/repository-layout.test.mjs scripts/lib/ci-workflow.test.mjs scripts/lib/check-docs.test.mjs`: 47 passed.
- The documentation-only path of the `changes` job, by hand: in a fresh clone of the branch with these changes and without `node_modules`, `git submodule update --init --depth 1 archi-master` and `node scripts/check-docs.mjs` (Node 24.22, as `.nvmrc` says) exit 0, and exit 1 with a missing path added to a document.
- Prettier and ESLint on the changed files; `git diff --check` clean.
- No smoke run, so no HealthyData commit applies: the fixes change documents, the check of the documents, its tests, and two comments of the workflow; no route, stored data, fixture, or runtime contract changes. The quoted HealthyData files were compared with its `main` at `f6071c6`.

## Known limitations and follow-up

- The check still sees a span on one line only, neither reference-style links nor the targets of Markdown links, and no root-level file without a slash.
- A name stays in `TOP_LEVEL_FOLDERS` after its folder is removed until no document names it; the test only requires that every folder of the checkout is listed.
- The rewrite of the development plan is #346; §11 of the agreements is #309.
