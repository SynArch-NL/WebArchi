# Commit summary: the review fixes of the bound on the label's Markdown tables (#475)

## Scope

The own review of pull request #483 (issue #475), at the head of its first commit: reviewers for correctness and tests, and for documentation and security, then a refutation of every candidate. Five findings held after the refutation (two P2, three P3); all five are fixed here.

## Changes

- **The comparison does not pin several guards of the port** (correctness-tests-1, P2): `apps/app-api/test/markdown-table.test.ts` compares the port with markdown-it's own rule on four more inputs (a head indented as code, a delimiter row outdented below a list item's head, a delimiter row indented as code, a body row outdented out of a list item) and on two tables at markdown-it's own bound per table: 256 rows of one cell under a head of 257 columns fill exactly 65,536 cells and keep the next row, and 255 such rows and a row without cells fill 65,537, which ends the table. The tables beyond the bound of empty cells are now a list of their own (`FILLED`), and the comparison of the web's tokens with markdown-it's own takes the list within the bound whole.
- **An update of markdown-it that changes the rule's cost passes unnoticed** (docs-security-1, P2): a new test pins the SHA-256 of the source of the installed markdown-it's rule of tables, `src/rules_block/table.ts` as its source map holds it, so an update that changes the rule fails until the port has been compared with the new rule and the hash updated. ADR-0022's consequences say what the tests check; the first commit summary's known limitation said that the comparison of tokens catches every change of the rule, which was not so, and is corrected there.
- **Two copies of the bound** (docs-security-2, P3): the bound is `MARKDOWN_EMPTY_END_CELLS` in `packages/core/src/markdown-tables.ts` (new, exported by `@webarchi/core`), with the explanation that the web's constant had; `apps/web/src/markdown.ts`, the app-api's port, and their tests import it, and neither declares its own. ADR-0022 choice 10 names it.
- **`boundTables` throws on a parse without an environment** (docs-security-3, P3): the port counts the bound by the parse's block state, which markdown-it makes once per text and uses for the blocks inside quotes and list items too, instead of by `state.env`, which markdown-it's `parse(source)` leaves undefined. A new test parses without an environment.
- **12 million tokens** (docs-security-4, P3): the comment of `apps/app-api/test/markdown-text.performance.ts` says 11 million, as counted (11,125,464).

Behaviour: none changes for the app-api's callers, which give the parse an environment; a parse without one now works instead of throwing. The web's bound is the same value from another module.

No Archi source is ported in this commit; the port remains markdown-it's (`src/rules_block/table.ts` of markdown-it 15.0.3, MIT).

## Validation

- `apps/app-api/test/markdown-table.test.ts`: 33 tests. Each of these mutations of `apps/app-api/src/models/markdown-table.ts` now fails one test: removing the check of the head's indentation as code, the check of the delimiter row's outdent, the check of its indentation as code, or the end of the table at a body row's outdent; markdown-it's bound per table at `0x10001` or at `0xffff`; and the bound keyed by `state.env` again.
- `pnpm check` (generated assets, types, lint, format, documents, dependency rules, unit and performance tests): passed, 5,621 unit tests with 2 skipped, and 32 performance tests.
- No smoke run in this round: the change is in a unit-tested parser rule, a constant's module, tests, and documents; the smoke suite runs in the pull request's CI. No stack test ran, so no HealthyData commit was used in this round (the first commit's smoke run used HealthyData `main` `7befee5`).

## Known limitations and follow-up

- The hash pins the rule's own source; a change in markdown-it's block state that both rules use reaches the port and markdown-it's rule alike, and the comparison of tokens covers it.
- Issue #484 (a label expression renders the documentation once per `${documentation}`, and its result has no bound) is outside this pull request.
