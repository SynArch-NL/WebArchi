# Commit summary: rules that a one-line change broke unnoticed get a test (#325)

## Scope

Issue #325 of the quality review of 2026-12: the one-line changes (mutants) that survived the unit tests outside the access rules. This workset adds a test per item of the issue, with the expected values written in the test, and keeps the list of mutants as a script that can be run again. It changes no runtime code.

## Changes

Tests, each in a file or `describe` of its own:

- `packages/semantic-install/test/is-current.test.ts`: the installer's verdict for every way in which HealthyData differs from a profile (a part with a triple missing, with a stale triple, either part of the profile `demo`), on states written by hand and on states read from the HealthyData stand-in (an empty dataset, one triple missing, one stale, the assets without the demo model, the demo model under the profile `empty`).
- `tests/integration/smoke-suite.mjs`: the step "the installation profile demo is current" asked the installer's own function only; it now also checks what that verdict rests on (triples expected, all installed, none missing, none stale, per part).
- `packages/editing/test/reads-of-table.test.ts`: a table with a row for each of the 49 operation types (and one per outcome of the three decisions that depend on the operation), stating the kinds read again, whether only the own view, and whether it confirms a gesture; the same per type for another tab's operation; and a test that the rows are the table's types, no more and no fewer. The expected reads are written out, not derived from `READS_OF`.
- `packages/editing/test/command-stack-hooks.test.ts`: the operation, step, and group handed to the executor for a run, an undo, and a redo; the hook of the undo and of the redo, with the result of that step; hooks kept through repeated undo and redo; the hooks of the command the step applies to; a failing hook does not take back the step; no hook for a refused step.
- `packages/model-rdf/test/reference-outside-model.test.ts`: two models stored side by side, and a reference from one to a concept that the other has (and to the other model itself) is refused; the test in `mapping.test.ts` that was titled for this pointed at an absent resource and is retitled "refuse a reference to a resource that is not stored".
- `packages/exchange/test/import-rules.test.ts`: no second connection for a relationship between an element and an element nested in it that the view draws, each way, and one for each that it does not draw; the normalised name of an element; the line width for -5, -1, 0, 1, 2, 3, 4, 5, 100, and none.
- `packages/exchange/test/export-rules.test.ts`: a property key used by two elements, and twice by one, has one definition, with the text of the definitions and the references written out, and reads back.
- `packages/exchange/test/csv-rules.test.ts`: a CSV property whose key the object has sets its value and adds none; the names of elements and relationships with line breaks and tabs.
- `apps/app-api/test/rules-model.ts`: a small model with known IDs, every list at the places 0, 1, 2, for the tests below.
- `apps/app-api/test/positions-after-gap.test.ts`: after a delete leaves a gap, the next place is the highest plus one, for a created element, folder, view, and specialization, a duplicate, a moved element, a restored object whose place is taken, a restored connection at its target, a diagram object moved into a container, and a connection that takes another source; each also exports the model, which fails on a duplicate place.
- `apps/app-api/test/moved-relationship.test.ts`: a relationship that leaves one side of a junction for the other is not held against itself at its old ends, both ways, and is still held to the relationships of the junction that stay.
- `apps/app-api/test/deletion-impact.test.ts`: the whole impact of a dry run, for a deleted view (no components of it), a deleted view that another view refers to, a deleted element, and an element deleted with one or all of the views that show it.
- `apps/app-api/test/tree-order-tie.test.ts`: three nodes with the same label at the same place are answered by the search in the order of their IDs, also page by page.
- `apps/app-api/test/operations-undo.property.test.ts`: the property of undo over 28 operation types, the view operations included (add, move and resize, reparent, reorder, bendpoints, router, note text, format, reconnect, delete from view), 150 sequences of up to 8 operations over the small model. It counts accepted and refused operations per type and requires that every type was accepted, that more were accepted than refused, and that the inverses included `restore` and `setConnectionEnds`. One app serves the sequences one after another, since each leaves the model as it was; a failing sequence starts a new one.
- `apps/app-api/test/operations.property.test.ts`: the earlier property test (10 types, 20 sequences over Archisurance) now counts accepted operations and fails when fewer than one per sequence, or no more than were refused, were accepted.

The list of mutants as a script:

- `scripts/lib/mutants.mjs`: 38 mutants as data (file, text to find, replacement, the test files that must fail, the packages that use the rule), with the rules to apply one; a text that is not in its file exactly as often as the mutant says is an error.
- `scripts/mutants.mjs` (`pnpm mutants`): copies the files of the repository to a temporary folder, makes each change there, runs the tests, and reports killed or survived with the names of the tests that failed. The working tree is never changed.
- `scripts/lib/mutants.test.mjs`: in `pnpm test`, holds every mutant to its file and its test files, so that the list cannot rot between runs.
- `package.json`: the script `mutants`. `docs/testing.md`: "Mutants: one-line changes that the tests must notice".

## The mutants, before and after

"Before" is the mutant against all tests of the packages that use its rule (`--packages`) on `main` at `71a7082`, without the tests of this workset. "After" is the mutant against the test file named with it. Line numbers are those of `71a7082`.

| Mutant | Where | Change | Before | After, killed by |
| --- | --- | --- | --- | --- |
| `installer-current-either` | `packages/semantic-install/src/install.ts:113` | `&&` to `\|\|` between nothing missing and nothing stale | survived | `is-current.test.ts` |
| `installer-current-some-part` | same line | `every` part to `some` part | survived | `is-current.test.ts` |
| `reads-of-reconnect-own-view` | `packages/editing/src/reads-of.ts:123` | `reconnect` reads its own view only | survived (editing, the app-api's table test, the web: 992 tests) | `reads-of-table.test.ts` |
| `reads-of-rename-own-view` | `:89` | `rename` reads its own view only | killed (`reads-of.test.ts`) | `reads-of-table.test.ts` |
| `reads-of-delete-image-no-images` | `:138` | `deleteImage` reads no images | survived | `reads-of-table.test.ts` |
| `reads-of-reorder-confirms-gesture` | `:120` | `reorderComponents` confirms a gesture | survived | `reads-of-table.test.ts` |
| `position-create-count` | `apps/app-api/src/models/operations.ts:3225` | the count for the highest plus one | survived | `positions-after-gap.test.ts` (create) |
| `position-profile-count` | `:2198` | the same, for a specialization | survived | same file (specialization) |
| `position-restore-count` | `:2740` | the same, for a restored object | survived | same file (restore) |
| `position-restore-target-count` | `:2774` | the same, at a connection's target | survived | same file (restored connection) |
| `position-duplicate-count` | `:3357` | the same, for a duplicate | survived | same file (duplicate) |
| `position-move-count` | `:3556` | the same, for a move | survived | same file (move) |
| `position-reparent-count` | `:5000` | the same, in a diagram container | survived | same file (reparent) |
| `position-connection-ends-count` | `:5467` | the same, for new connection ends | survived | same file (connection ends) |
| `moved-relationship-at-old-ends` | `:3088` | the moving relationship stays in the graph | survived | `moved-relationship.test.ts` |
| `impact-components-of-deleted-views` | `apps/app-api/src/models/deletion.ts:202` | components of deleted views are listed | survived | `deletion-impact.test.ts` |
| `tree-order-tie-by-id-reversed` | `apps/app-api/src/models/reader.ts:709` | the tie-break by ID reversed | survived | `tree-order-tie.test.ts` |
| `exchange-nested-connection-twice` | `packages/exchange/src/exchange/import.ts:936` | no check for a drawn connection, outer to nested | survived | `import-rules.test.ts` |
| `exchange-nested-connection-twice-reverse` | `:942` | the same, nested to outer | survived | `import-rules.test.ts` |
| `exchange-property-key-defined-twice` | `packages/exchange/src/exchange/export.ts:347` | a key is numbered at every use | survived | `export-rules.test.ts` |
| `csv-property-key-added-twice` | `packages/exchange/src/csv/import.ts:435` | an existing key is added again | killed (`csv-importer.test.ts`, testDoImportWithUpdatedElements) | `csv-rules.test.ts` |
| `csv-element-name-not-normalised` | `:308` | the name as written | survived | `csv-rules.test.ts` |
| `csv-relationship-name-not-normalised` | `:371` | the name as written | survived | `csv-rules.test.ts` |
| `exchange-element-name-not-normalised` | `packages/exchange/src/exchange/import.ts:328` | the name as written | survived | `import-rules.test.ts` |
| `exchange-line-width-lower-bound` | `:688` | `< 0` to `< -1` | survived | `import-rules.test.ts` |
| `exchange-line-width-zero-kept` | `:688` | `< 0` to `<= 0` | survived | `import-rules.test.ts` |
| `exchange-line-width-upper-bound` | `:691` | `> 3` to `> 4` | survived | `import-rules.test.ts` |
| `exchange-line-width-upper-value` | `:692` | `3` to `4` | survived | `import-rules.test.ts` |
| `command-stack-hooks-swapped` | `packages/editing/src/command-stack.ts:216` | the hooks of undo and redo swapped | survived | `command-stack-hooks.test.ts` |
| `command-stack-hooks-lost` | `:215` | the hooks dropped after the first step | survived | `command-stack-hooks.test.ts` |
| `command-stack-hook-failure-thrown` | `:219` | a failing hook fails the step | survived | `command-stack-hooks.test.ts` |
| `command-stack-run-step` | `:146` | a run handed over as a redo | survived | `command-stack-hooks.test.ts` |
| `command-stack-run-group` | `:146` | the group not handed over | survived | `command-stack-hooks.test.ts` |
| `command-stack-history-step` | `:211` | an undo or redo handed over as a run | survived | `command-stack-hooks.test.ts` |
| `command-stack-history-operation` | `:215` | the redo sends the undo's operation again | killed (`command-stack.test.ts`) | `command-stack-hooks.test.ts` |
| `undo-set-bounds-keeps-new-bounds` | `apps/app-api/src/models/operations.ts:4923` | the inverse of a move keeps the new bounds | killed (`view-operations.test.ts`) | `operations-undo.property.test.ts` |
| `undo-reorder-keeps-new-place` | `:5049` | the inverse of a reorder keeps the new place | killed (`view-operations.test.ts`) | `operations-undo.property.test.ts` |
| `reference-into-another-model` | `packages/model-rdf/src/from-triples.ts:206` | no check that the resource belongs to the model | survived (model-rdf and the app-api: 1373 tests) | `reference-outside-model.test.ts` |

33 of the 38 survived before; all 38 are killed after. The five that were killed already are kept as controls: one per table or rule whose neighbours survived, and the two inverses that show that the property test notices a view operation whose undo restores less than it changed.

Where `main` had moved since the review at `1d6aafd`: every mutant the issue names still survived. In the first run of the "before" column, four mutants of the app-api (the tie-break of the tree order, the reference into another model, and the places on a reparent and on new connection ends) were reported killed; run again with the names of the failing tests, all four survived all tests. The first run was made under heavy load, and a failing test with a time limit counts as a kill. The script now names the tests that failed, and `docs/testing.md` says why.

The mutants of #323 (the access rules) are not in the list: its tests are written on another branch, so every one of them would be a survivor here, and the script's exit would say so. They fit the same form and can be added with that branch's tests.

## Archi sources

None ported. The tests of the exchange and CSV rules state behaviour that was ported earlier, and name where Archi has it: `XMLModelImporter` (`addNestedConnections`, the normalised name, "Line width" of the connection style: below zero becomes 1, above 3 becomes 3, zero stays), `XMLModelExporter.getAllUniquePropertyKeysForModel`, and `CSVImporter` (`importProperties` with `getProperty`, `normalise`).

## Validation

- `pnpm mutants`: 38 mutants, 38 killed, each by the test written for it (the names are in the run's report).
- `pnpm mutants --packages` on the tree without the new tests: the "before" column above.
- An interrupted run (`SIGINT`) left no temporary folder and no change in the working tree.
- `pnpm check`: passed (326 test files, 4643 tests passed and 2 skipped; the 6 performance files with 20 tests).
- The smoke suite without GUI specs, because the smoke step changed: 163 of 163 steps passed on a fresh smoke stack, HealthyData at `f6071c6` (`origin/main`).
- Not run: the GUI suite (no GUI flow changes), the preview (no runtime change).

Run time of the changed and new test files, measured together in one run on a machine that was heavily loaded by other runs (the numbers are upper bounds; the unit suite runs its files in parallel):

| File | Before | After |
| --- | --- | --- |
| `apps/app-api/test/operations.property.test.ts` | 35 s | 29 s (the same work; the difference is load) |
| `apps/app-api/test/operations-undo.property.test.ts` | – | 9 s (150 sequences; 154 s with an app per sequence, before the sequences shared one) |
| `apps/app-api/test/positions-after-gap.test.ts` | – | 15 s (ten apps) |
| `apps/app-api/test/deletion-impact.test.ts` | – | 2 s (one app) |
| `apps/app-api/test/moved-relationship.test.ts` | – | 6 s |
| `apps/app-api/test/tree-order-tie.test.ts` | – | 4 s |
| `packages/semantic-install/test/is-current.test.ts` | – | 6 s (two installations of the demo profile) |
| the tests of editing, exchange, model-rdf, and `scripts/lib/mutants.test.mjs` | – | below 0.1 s each |

## Known limitations and follow-up

- The place of the specializations that a paste brings (`nextPlace` in the paste of `apps/app-api/src/models/operations.ts`) is the same kind of rule as the places above and has no mutant and no test of a gap.
- The property test draws 28 of the 49 operation types (and reaches `restore` and `setConnectionEnds` through inverses). Not drawn: the imports, the images, paste, generate view, the property-key and property-list operations, the profile changes other than create and delete, the appearance and ARM settings, label expressions, and the relationship attributes other than the junction type.
- A kill by `--packages` is only as good as the test that failed; under load, a test with a time limit can fail by itself.
- Found while writing the property test, and not changed here (no runtime change in this workset): the undo of `invertRelationships` is refused with `400 InvalidRelationship` when the stored model holds a junction whose relationships the rules would not allow together, as an imported file can (a triggering from a business object into a junction that leads on to a business process). The inverse, `setConnectionEnds`, checks the earlier ends against the rules, and they fail the rule that the stored model already broke. It is reported in the pull request for a decision.
