# Commit summary: the Validator shows the objects with an ID that the import refuses, and repairs them (#459)

## Scope

Issue #459, found by the review of the pull request of #372. Since #372 the validation of a model names the objects whose stored ID no new object may have (`invalidIds`), and the operation `changeId` gives one a new ID in place. The web showed `invalidIds` nowhere and offered no repair, so a user of the web could neither see nor repair such an object.

This workset shows them in the Validator of both shells, each with its problem, and offers an editor `New ID`, which sends `changeId` and is undoable as every edit. The operation and the validation are unchanged (#372).

The branch is `feat/459-validator-invalid-ids` from `main` at `37a2589`.

## Changes

- **`apps/web/src/model/idRepair.ts`** (new): what both shells share. `useInvalidIdTexts` words an entry: its name, or its ID when it has none; its ID, shortened after 60 code points with the count of its characters; and its problem. `useIdRepair` tells whether the user may repair (an editor or an owner, `canEditWith`), and repairs: it runs `changeId` under the command label `New ID`, with the target's kind and stored ID, the version that the validation gave as `expected`, and a new ID from `createArchiId`, then validates again. The object is never read by its address, so an object with an ID of more than 200 characters is reached as the operation expects.
- **`apps/web/src/model/validation.ts`:** the type `InvalidIdObject`, an entry of `invalidIds`.
- **The classic shell:** `apps/web/src/workbench/validator/InvalidIds.tsx` (new), a region "IDs to repair" above the tree of the issues, with its styles in `ValidatorPanel.module.css`; `ValidatorPanel.tsx` renders it (five lines). Its buttons wait while a validation is under way, so that a repair always sends the version of the last answer.
- **The touch shell:** `apps/web/src/touch/ValidatorSheet.tsx` lists them in a section before the categories, also when Archi's checks find nothing, with the styles in `Touch.module.css`. The count beside `⤢` counts each such object as an error.
- **`packages/texts/src/en.ts`:** the texts of the list (`validator.invalidIds`) and the command label `editing.labels.changeId`, `New ID`.
- **`docs/adr/0007-rdf-mapping-of-models.md`:** choice 9, the repair in the web.

No Archi source was ported. Archi has no command that changes an ID; the new ID is made as Archi makes one (`UUIDFactory.createID`, already ported in `packages/core/src/ids.ts`).

## Choices

1. **Where the list shows.** **Chosen:** beside the issues, a region above the classic tree and a section before the touch categories, shown also when Archi's checks find nothing. **Not chosen:** a category or issue of the tree, since ADR-0007 (choice 8) keeps them out of Archi's checks. The app-api answers them whatever checks are asked, but the web validates only with at least one rule of Preferences... on, so with every rule off the list does not show and the Validator says so (corrected by the review fixes, `commit-summary-459-review-fixes.md`).
2. **The new ID.** **Chosen:** the client makes it, as Archi makes one (`id-` and a UUID), as for a created object. **Not chosen:** an ID that the user types, since the problem is the ID and not its text, and the rule could still refuse what is typed. Recorded in ADR-0007, choice 9.
3. **After the repair.** **Chosen:** the Validator validates again, so the list shows what is left. **Not chosen:** removing the entry from the list in the web alone, since an Undo would bring the object back without the list knowing; the classic Validator says "The model has changed since." after an Undo, as after every edit, the touch sheet keeps its result until Validate, as after every edit, and Validate shows the entry again in both (corrected by the review fixes).
4. **A reader.** **Chosen:** sees the list without `New ID`, as every edit is offered only to an editor. **Not chosen:** hiding the list, since a reader may need to tell an editor about it.
5. **The touch count.** **Chosen:** each such object counts as an error beside `⤢`, as the model cannot be exported with it, or its export is refused where it comes in again (corrected by the review fixes: white space and half of a surrogate pair make the export itself fail, ADR-0007, choice 7). **Not chosen:** leaving the count to Archi's issues, which would show no count for a model whose only problem is such an ID.

## Tests

- `apps/web/test/validator.test.tsx`, the classic shell: a validation that answers two entries (a concept with an ID of 250 characters, a view without a name with white space in its ID) shows them with their problems beside the issues; `New ID for Long Actor` sends `changeId` with the full stored ID, the validation's version, and a new `id-` ID, reads no object by its address, and the list shows what is left after the validation that follows; `Undo New ID` sends the inverse that the answer gave. A reader sees the list without the button, and the OK row when Archi's checks find nothing.
- `apps/web/test/touchTools.test.tsx`, the touch shell: the same repair and Undo from the Validator's sheet and the bar's `↶`; a reader sees the list without the button, before the categories, and the count holds the entry.
- `tests/gui/specs/validator.spec.ts`, against the smoke stack: an imported model's node is given the ID `vt node` by the form of `changeId` that restores; the Validator lists it, `New ID` repairs it (the validation of the app-api names nothing after it), `Undo New ID` gives the old ID back, which Validate shows again, and a second repair leaves an export that passes Archi's checker.
- Mutations: with another `expected` than the validation's version, the two repair tests fail; without the validation after the repair, they fail too (the list keeps the repaired object).

## Validation

- Targeted: `apps/web/test/validator.test.tsx` and `touchTools.test.tsx` (28 tests), `apps/web/test/styles.test.ts`, `scripts/lib/text-keys.test.mjs`; the typecheck of the web and of the GUI suite; ESLint and Prettier on the changed files.
- `pnpm check`: passed (377 test files, 5,523 tests, 2 skipped; the performance suite 24 of 24).
- The smoke suite with `validator.spec.ts` on a fresh smoke stack with HealthyData `main` at `7befee5`: 169 of 169 smoke steps passed, and `validator.spec.ts` 3 of 3 (the run finished after this commit was made; its result was added by the review fixes).

## Known limitations and follow-up

- An object with an ID of more than 10,000 characters is listed, but `changeId` refuses it (ADR-0014, "A new ID for a stored object"); its `New ID` shows the refusal as a notice. The way out stays to delete or replace what holds it.
- The classic Validator still shows its OK row when Archi's checks find nothing and IDs are listed above it; OK speaks of Archi's checks.
