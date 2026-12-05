# Commit summary: the review fixes of the machine-checked rules (#332)

## Scope

The fixes of the review of pull request #399 (#332). Reviewers per angle (correctness, security and tests, documents and the rules of this repository) gave their candidates to a separate reviewer who tried to refute each: 15 findings held (5 P2, 10 P3) after duplicates were merged, and two candidates were refuted (that `fetch`, `showModal`, and the translate cast are matched by name, which a rule of syntax does by design; and the part of a documentation finding about the commit summaries and the stack lock). This commit fixes 11 of them and leaves 4 to follow-up issues, as their work needs a change of the workflow or of code outside this issue.

## Changes, per finding

- **Two checks read documents that CI counts as documentation only (P2).** The check of the third-party notices moved from a unit test into `pnpm docs:check` (`scripts/lib/third-party-notices.mjs`, run by `scripts/check-docs.mjs`), which the documentation-only path of CI runs; it names the line of a path that no Archi plugin has. The route-table test needs the app, and treating ADR-0011 as code is a change of the workflow: it stays, with #ISSUE-adr-0011-as-code, named in the test's header and in `AGENTS.md`.
- **The daily check of waiting issue references is left out without an issue (P2).** It needs a step of the workflow's daily job: #ISSUE-waiting-references, which also takes the check that a list names only open issues (below). The pull request keeps `Closes #332`, with every item of #332 done or carried by a named issue (knip by #92).
- **`AGENTS.md` claimed a check for every rule (P2).** "The checks behind the rules" now has two lists: the rules that a check holds, with the check (in CI unless the item names the script that refuses at run time), and the rules that only the reviews hold (secrets, the web's own truth, the naming of Archi sources, EPL code, the trademarks, the commit summaries and their HealthyData commit, and the rules of the stacks that no script refuses). GET routes writing nothing is named with the read smoke's fingerprint.
- **Disable comments were not counted (P2).** `scripts/lib/lint-listing.test.mjs` reads the comments of every file that ESLint reads (through ESLint's parser, so that a string is no comment) and refuses a disable comment that names no rule and a comment that configures a rule of #332; a disable comment that names one needs its reason after ` -- `, and their number per rule is pinned (`DISABLED`, all zero now). Chosen over refusing them all, as the rules' messages offer the disable comment for a violation that has to stay; a new one changes the test, where a reviewer sees it.
- **Two shrinking lists named no open issue (P3).** The export's missing row in ADR-0011 is #ISSUE-adr-0011-export-row and the imports past the packages' entries are #ISSUE-package-entries, each named beside its list.
- **"Every source" held only in the files that ESLint reads (P3).** `pnpm docs:check` now refuses a raw invisible character or non-character in every text file that Git tracks, documents, styles, HTML, compose files, and shell scripts included, beyond what the lint list allows a file (`scripts/lib/invisible-characters.mjs`, which the lint rule imports its pattern from). No file needed listing.
- **Where the rules apply was sampled (P3).** The test now asks ESLint for every file that Git tracks and ESLint reads, and compares each rule's severity with where `AGENTS.md` says it applies; ESLint may ignore only the generated API clients.
- **The examples left out characters and a global (P3).** U+2028, U+2029, U+FDD0, U+FDEF, U+1FFFE, U+10FFFF, and `self.fetch` are among the refused examples.
- **The generators' rule had no test (P3).** The fixture has a generator import a file of core other than its namespaces, which only that rule refuses.
- **"A new violation fails at once" overstated the lint lists (P3).** `AGENTS.md` and `docs/testing.md` say that the lists count per file and rule, so in a listed file a new violation that replaces a fixed one passes, and a listed function may grow. ESLint's suppressions have no bound per function; that stays a known limitation.
- **The compose list exempted a whole path (P3).** A digest of production's values at each stack's listed paths is pinned (`productionDigest` in `scripts/lib/compose-parity.mjs`), so a change of production's value at a listed path fails until someone has looked at the stacks and written the new digest.
- **A folder under `packages/` without a package broke two checks (P3).** `.dependency-cruiser.cjs` reads the entries of a folder with a `package.json` only, and `scripts/lib/text-keys.mjs` the `src` folders that exist.
- **`docs/testing.md` put the compose differences among the shrinking lists (P3).** They are described apart, as differences on purpose that #319 decides on.
- **The commit summary did not record the full check (P3).** `commit-summary-332-rules-checked.md` now says what it was: 352 test files, 5,101 tests passed and 2 skipped. Corrected there because that statement was missing.
- **#332's criterion of failing on a closed issue was replaced without saying so (P3).** The choice is named in the pull request: listing mode, which fails on a new violation at once; the check of the issues' state is #ISSUE-waiting-references.

## Not fixed, with the reason

- ADR-0011 as code for the route-table test, and the daily check of waiting references and of the lists' issues: both need a change of `.github/workflows/`, which this pull request does not make (#ISSUE-adr-0011-as-code, #ISSUE-waiting-references).
- The export's row and the imports past the entries: work in the app-api's tests and in the scripts beyond #332 (#ISSUE-adr-0011-export-row, #ISSUE-package-entries).

## Validation

- Targeted: `scripts/lib/lint-listing.test.mjs` (16), `scripts/lib/architecture-rules.test.mjs` (20), `scripts/lib/check-docs.test.mjs` (14), `scripts/lib/third-party-notices.test.mjs` (3), `scripts/lib/compose-parity.test.mjs` (6), `scripts/lib/text-keys.test.mjs` (4); `pnpm docs:check`, `pnpm typecheck:scripts`, and ESLint on the changed files pass.
- Mutations that make them fail: `self` taken out of the globals of `fetch`; the separators taken out of the pattern; the non-characters narrowed to U+FFFE and U+FFFF; a configuration block that turns `no-unknown-cast` off for one package; a disable comment for `no-unknown-cast` without a reason, and `/* eslint-disable */`, in a source of the app-api; the generators' rule pointed at no file; the filters of the package folders removed; a scope taken from the app-api's client in production's `AUTH_CLIENTS`; and the new conditions of `scripts/check-docs.mjs`'s exit taken out.
- `pnpm check` in full passed: 352 test files, with 5,112 tests passed and 2 skipped, and the performance budgets (20). A first run failed only on an unhandled error of a timer in `apps/web/test/editingRenders.test.tsx` that fired after the test's environment was gone, under the load of other checks; the file passes alone, and the rerun passed. This commit changes no code of the web.
- No smoke run: no runtime code, contract, or GUI flow changed. No HealthyData commit was used.

## Known limitations and follow-up

- The lint lists count per file and rule: in a listed file a new violation that replaces a fixed one passes, and a listed function may grow without a bound.
- The digest of the compose list says that production changed at a listed path, not which path.
- #ISSUE-waiting-references, #ISSUE-adr-0011-as-code, #ISSUE-adr-0011-export-row, and #ISSUE-package-entries carry what is left.
