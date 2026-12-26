# Commit summary: tests hold what the editor answers before its parts move (#315)

Refs #315. The guard tests that the issue asks for before `apps/app-api/src/models/operations.ts` is split; the split of its first parts is the next commit (`commit-summary-315-editor-context-and-text.md`).

## Scope

The operations on one object (its texts, attributes, properties, and formats), and what every operation goes through: the checks of the request, the snapshot of the target, the places in lists, the check that the model is stored, and the last change. No code changes.

## Changes

- **`apps/app-api/test/one-object-edits.test.ts`:** each of the 21 operations on one object but `setAppearanceDefaults`, whose own test holds it, answers the inverse that sets the object back to its version, from a model in which every value differs from its default. One that sets what the object has changes nothing, and its inverse is the edit itself. Each refusal is held to its words: an object without the attribute, a text that no file can hold, a place beyond the list, a stale version.
- **`apps/app-api/test/model-gone.test.ts`:** one operation of every type on a model that is gone, with the answer. The table is typed by the contract, so a new type asks for its row.
- **`apps/app-api/test/editor-context.test.ts`:** what is refused of a request before anything is read, without a call to Trilibre; the last change after two edits, and the lock of a model without an Archi ID; and the places in a list.

## Archi

Nothing ported.

## Validation

- The 158 tests pass on the code as it is.
- **Mutations:** 115 one-line changes to the code that moves, each run against the test files of the operations that use it. 43 went unnoticed. With the new tests, four are left:
  - three change nothing that an answer can show: the default of an access type that is always read, the interface of a view that every view has, and the filter of a snapshot to what its queries already select;
  - the size of an inverse beyond the operations contract is held by `apps/app-api/test/operation-cost.performance.ts`, which the runs left out.
- **The check that the model is stored,** taken out of each of its 12 builders in turn: 11 are noticed. That of a create is not, because the folder that the create names is looked for in the same model at the same time, and answers first that it is missing.
- Not run for this commit: the smoke suite, as nothing but tests is added.

## Known limitations and follow-up

- None from this commit.
