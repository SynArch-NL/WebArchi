# Commit summary: the table of own versions covers every operation type, held to the contract (#304)

## Scope

Issue #304, a medium finding of the quality review 2026-12 (#333). `packages/editing/src/own-versions.ts` moves an edit on over the client's own earlier edits of the same object, so that two edits in a row do not meet as a conflict (ADR-0014). It knew where an operation carries its versions through four hand-written switches over the operation types (what a type changes, what it depends on, where its versions are, and how to replace them), each ending in a permissive default. Three operation types that carry an `expected` fell into those defaults: `setAppearanceDefaults`, `setPropertyLists`, and `createProfile`.

Reproduced first, as tests of the editing package that failed on `main`: `expectations` answered an empty list for `setAppearanceDefaults` and for `setPropertyLists` and `createProfile`. So after an own change of the appearance defaults nothing was recorded, and the next edit of the model (its purpose, its name, its ARM settings) still expected the version before it: a conflict with the user's own change. The other way round, appearance defaults after an own change of the purpose were not moved on either, as the replacing switch did not know the type.

The branch is `fix/304-own-versions-exhaustive` from `main` at `7ff3b19`.

## Changes

- **`packages/editing/src/own-versions.ts`:** the four switches are one table, `OWN_VERSIONS_OF`, a mapped type over the operation types of the generated client, as `READS_OF` of `reads-of.ts` is: a type without a decision, or with a decision that does not fit its form, fails the typecheck. The editing package still imports nothing of the app-api.
  - A decision says where the type carries its versions (one function, `versions`, which both finds and replaces them, so the two cannot differ), what the operation changes (`changes`), and over which own changes it is not moved on (`notOver`). A type that expects no version of an object says `NO_OBJECT_VERSIONS`, with the reason beside it.
  - **`setAppearanceDefaults`:** expects the model's version. It is followed by the next edit of the model, and it is moved on over an own edit of another field of the model. It is not moved on over an own edit of the appearance defaults themselves: both shells build the whole set from the read, so a second one moved on would put back what the first changed. It keeps its version and meets the conflict, after which the panel reads again; this is what `setArmSettings` does, for the same reason. A change of its own kind, `appearanceDefaults`, keeps the two settings apart: ARM settings are moved on over an own change of the appearance defaults, and the reverse.
  - **`setPropertyLists`:** each list's object with its version; like `setProperties`, not moved on over an own edit of the properties, and an own one is not followed by a property addressed by its place.
  - **`createProfile`:** the concepts that take the specialization back, each as a concept with its version.
  - **`replaceModel`:** decided as no object version. Its `expected` is the version of the whole content of the model, a hash that no object has and that no answer gives, so there is nothing to move it on to; it is an inverse only, which the stack sends as it is.
  - The fourteen types without an `expected` in the contract say so in one group. Every other type keeps the decision it had, but for the name of what `setProfile` changes: `fields`, where the old switch did not name it and so said `other`. No operation depends on either, so nothing behaves differently. The comments now give the reason per group.
  - An operation type that the table does not know at run time is left as it is. Before, the default moved on anything with a `target` and an `expected`; no such type exists, since the table and the client's types come from the same contract.
- **`apps/app-api/test/own-versions.test.ts`** (new), beside `reads-of.test.ts`: the table decides every operation type of the contract and names no other. For every type it fills a sample from the schema (every optional property, two items per list, a text of its own per string), finds every `expected` in the sample at any depth, and asks that `expectations` gives exactly those, each for the object beside it. An `expected` without a `target` beside it needs a decision in the test (`setPurpose`, `setArmSettings`, `setAppearanceDefaults`: the model; `createProfile`: the concept of the ID); a type with an `expected` and no expectation needs a reason there (`replaceModel` alone). A schema form that the test cannot fill throws, and one test holds the counts of some samples, so that the test cannot pass on nothing.
- **`packages/editing/test/own-versions.test.ts`:** three tests: two edits in a row with the appearance defaults (both orders, twice the defaults, and beside the ARM settings); the versions in the lists of `setPropertyLists` and `createProfile` with what they are and are not moved on over; and `replaceModel` and an unknown type left alone.
- **`docs/testing.md`:** the sentence on the editing package's tests names the contract test. **`docs/performance-plan.md`:** a reference to line numbers of `own-versions.ts` names the method instead.

Comparable places, searched for in `packages/*/src` and `apps/web/src`, the touch shell included (`switch` over an operation's type, comparisons of an operation's type with a literal, `'expected' in`, tables keyed by the operation types): none besides `READS_OF`, which is tied to the contract already. The web names an operation type only to read a new element's ID out of a compound and to recognise an `addComponents` (`apps/web/src/views/viewEdits.ts`), each a single case and no table.

Nothing was ported from Archi.

## Validation

- Mutations, each restored afterwards:
  - `main`'s `own-versions.ts`: two of the three new tests of the editing package fail.
  - `setAppearanceDefaults` removed from the table: the typecheck of the editing package fails. `replaceModel` given the decision of an operation with a target: the typecheck fails.
  - `createProfile` as `NO_OBJECT_VERSIONS`: the contract test fails (two tests), and the editing package's test.
  - `setConnectionEnds` without its connections: the contract test fails.
  - `setAppearanceDefaults` as `NO_OBJECT_VERSIONS`: the contract test and the editing package's test fail. Without its `notOver`: the editing package's test fails.
  - `setPropertyLists` without its `notOver`: the editing package's test fails.
  - `replaceModel` as an operation of the model: the contract test and the editing package's test fail.
- `pnpm check`: passed (unit tests 3776 passed, 2 skipped, in 304 files).
- The web's unit tests of quick edits (`touchEdits`, `views`, `propertiesTab`, `touchMenus`, `touchTextInput`, `documentationPreview`): 118 passed.
- Smoke stack, fresh, with HealthyData at `origin/main` (`f6071c6`): `pnpm smoke:integration` 161 of 161 steps; the GUI specs `quick-edits.spec.ts`, `formatting.spec.ts` (which sets the appearance defaults), and `touch-shell-tools.spec.ts`: 27 passed (18 and 9).
- Not run: the rest of the GUI suite, which CI runs; `pnpm compare:archi`, as nothing drawn changed.

## Known limitations and follow-up

- Two changes of the appearance defaults in a row, the second sent before the model is read again, still meet a conflict, on purpose (above); so do two of the ARM settings. This is the intended behaviour, recorded as a row in "Other decisions" of `docs/adr/README.md`; it is no open work and needs no issue.
- An operation without an `expected` (a new element in a folder, components added to a view, a change of property keys) changes objects whose earlier version the client does not send, so the table cannot record it: an edit of such an object right after it, before the read, expects the version before and conflicts. The issue is about the types that carry an `expected`; this is not changed here and is the work of #365.
- The sample of the contract test is no valid request (its texts match no pattern); it has the form that the table reads.
