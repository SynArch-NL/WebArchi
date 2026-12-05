# Commit summary: the second review fixes of the machine-checked rules (#332)

## Scope

The fixes of the second review of pull request #399 (#332), of the head after the first review's fixes. Reviewers per angle (correctness, security and tests, documents and the rules of this repository) gave six candidates to a separate reviewer who tried to refute each: all six held (1 P2, 5 P3), none was refuted. One detail of a candidate was corrected by the refutation: the unit test of the notices checked a folder as a file only since the first review's fixes, so the difference between it and `pnpm docs:check` came with those fixes. This commit fixes all six.

## Changes, per finding

- **The guard of the disable comments parsed every file as TSX (P2).** A `.ts` file with a generic arrow function (`<T>(call: () => Promise<T>) => …`) and any text `eslint` made `scripts/lib/lint-listing.test.mjs` fail with a parse error that named no file, while ESLint linted the file. `switchingOff` now parses each file as its extension says (`.ts`, `.tsx`, `.mjs`, `.cjs`, `.js`), as ESLint does, and its error names the file and line. A test reads a generic arrow function in a `.ts` file, a `.cjs` file, and JSX in a `.tsx` file, and expects the error to name the file.
- **The disable comment of `webarchi/no-invisible-characters` passed ESLint but not `pnpm docs:check` (P3).** Decided: one route only. `pnpm docs:check` reads no comment, with Node's built-ins only, so the rule gets no disable comment: it is out of `DISABLED`, and a test refuses any comment that switches it off. A raw character that has to stay is written as an escape or an entity, as the message of `docs:check` already says. The header of `scripts/lib/invisible-characters.mjs`, `eslint.config.mjs`, `scripts/lib/lint-rules.mjs`, `AGENTS.md`, and `docs/testing.md` say so.
- **A block `eslint-disable` of a rule of #332 counted as one comment (P3).** Decided: refused. `/* eslint-disable <rule> -- <reason> */` holds until an `eslint-enable` or the end of its file, so one admitted comment would hide every later violation there. `switchingOff` now tells such a comment (`block`) from one for its line or the next (`disable`), and the test refuses the block form as it refuses one without a rule; `DISABLED` counts only the line forms. Chosen over counting the violations under a block, which needs ESLint's own report of suppressed messages for every file, and over a note of the limitation, as `DISABLED` is zero for every rule and a comment for its line is enough for a violation that has to stay.
- **The notices' check in `docs:check` took a folder for a file (P3).** `scripts/check-docs.mjs` now passes a callback that asks for a file, as the unit test does. The test of the script names a folder of a plugin in the notices and expects it to fail.
- **"The checks behind the rules" claimed more than its lists held (P3).** The rules of `AGENTS.md` that say "always", "never", "every", or "all" about the code, the documents, or the stacks and were in neither list are added to the list of those that the reviews alone hold: the language of the repository's content, real personal data, the web never deciding from the app-api's `access` answers, a deviation from Archi recorded in the commit summary, and no stack started with plain `docker compose`. The opening sentence stays, as #332 asks for the check behind each such rule.
- **`docs/testing.md` gave `pnpm docs:check` its old scope (P3).** The table of the test layers has rows for the length of paragraphs, the raw invisible characters, and the third-party notices, and a paragraph after the one on the values of an installation describes the three checks of #332 in the script. The item on the lint rules was split, its disable comments in an item of their own, so that neither is over 1,000 characters.

## Validation

- Targeted: `scripts/lib/lint-listing.test.mjs` (18), `scripts/lib/check-docs.test.mjs` (14), `scripts/lib/third-party-notices.test.mjs` (3), `scripts/lib/architecture-rules.test.mjs` (20); `pnpm docs:check`, `pnpm typecheck:scripts`, and ESLint on the changed scripts pass.
- The case of the review: a comment `// eslint-disable-next-line no-console -- a log` at the head of `apps/app-api/src/models/operations.ts`, which holds a generic arrow function, made the listing test fail before; with this commit, all 18 tests pass.
- Mutations that make the tests fail: every file parsed as TSX again (one test); a block comment taken as a comment for a line (two); a temporary source with a disable comment for `webarchi/no-invisible-characters` (two), and one with a block `eslint-disable` of `webarchi/no-unknown-cast` (two); the notices' callback of `scripts/check-docs.mjs` back to `existsSync` alone (one).
- `pnpm check` in full passed: 352 test files, with 5,114 tests passed and 2 skipped, and the performance budgets (20).
- No smoke run: no runtime code, contract, or GUI flow changed. No HealthyData commit was used.

## Known limitations and follow-up

- What the first review's fixes left stays with #403, #404, #405, and #406.
