# Commit summary: the machine-checked rules after `main` was merged in (#332)

## Scope

Pull request #399 (#332) after `main` was merged in, with #377 (dompurify), #368 (the editor of a connection without a text), #370 (the kept install variant), and #324 (one stand-in for HealthyData). The merge had no conflict and is a plain merge commit; this commit brings the lists that the rules of #332 hold up to date with the merged code. What that code brought in before the rules existed is listed, as the rules list what the code had when they came; nothing that it fixed was on a list.

The coordinator's own review of the third review's fixes (`commit-summary-332-review-fixes-3.md`) found nothing.

## Changes, per list

- **The paragraphs over 1,000 characters** (`scripts/paragraph-lengths.json`): `docs/testing.md` from 32 to 33, for the paragraph that #324 added on the one stand-in for HealthyData (2,266 characters). The total that `scripts/lib/paragraph-lengths.test.mjs` pins goes from 55 to 56. The other reference documents keep their numbers; the cell that #370 rewrote in the table of `.cache/` stays under the length.
- **The lint list** (`eslint-suppressions.json`) is unchanged: ESLint passes on the merged code, so it brought in no new violation of a rule of #332, and `pnpm exec eslint . --prune-suppressions` takes nothing off, so it fixed none. The totals of `scripts/lib/lint-listing.test.mjs` stay (172 casts through `unknown`, 82 long functions, 10 casts of the translate function, 10 invisible characters, 8 calls of `showModal`, 7 calls of `fetch`).
- **The new `testing/` folders** of `packages/healthydata-client` and `packages/semantic-install` (#324) are, like `test/`, outside the rules on the source of the apps and the packages, and under the rule on invisible characters; the listing test that compares every linted file with where AGENTS.md says each rule applies passes for them. Their entries, which the packages' `package.json` now export, count as entries for the rule of dependency-cruiser that code outside a package reaches it through one. Whether production code may import them is #402, not this pull request.
- **Unchanged and passing:** the imports that dependency-cruiser lists (three), the compose parity of production and the demo with its digest, the text keys, the route table of ADR-0011, the exchange names, and the list of `scripts/typecheck-scripts.test.mjs` after #370 took a file off `scripts/typecheck-pending.json`.

## Validation

- `pnpm check` in full passed: 355 test files, with 5,159 tests passed and 2 skipped, and the performance budgets (20).
- No smoke run: no runtime code, contract, or GUI flow changed. No HealthyData commit was used.

## Known limitations and follow-up

- None beyond those of the earlier summaries of #332.
