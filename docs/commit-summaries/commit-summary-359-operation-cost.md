# Commit summary: the cost of an operation follows the objects it names (#359)

## Scope

Issue #359, found by the review of pull request #356 (#294): three operations grew with the square of their items, a delete read a target once for every time it was named, the arrays inside the objects that an operation carries and the keys of its records had no bound, and an edit whose inverse held more items than the limit was refused as a defect (`500 StoredModelInvalid`). Branch `fix/359-operation-cost-bounded` from `main` at `b87f320`.

## Changes

- **Versions in one pass** (`apps/app-api/src/models/versions.ts`): `objectVersions` and `storedVersions` give the version of many objects from one pass over the triples, each triple going to the objects it belongs to (`ownersOf`, new in `packages/model-rdf/src/iris.ts`, the module that reads IRIs). Each version is the one that `objectVersion` gives for the object alone. `restore` (and so `addComponents`), `duplicate`, and `delete` use them; `delete` computed the version of each target over every deleted triple, the same defect.
- **Places at the end of a list without a walk over it** (`ListPlaces` in `apps/app-api/src/models/operations.ts`): `restore` placed every object without a free place, and every connection at its target, with `Math.max(...used)` over the list, and `duplicate` walked the list for every copy. `ListPlaces` keeps the end of each list as it fills it, with the same places as before.
- **The inverse's expected versions by target** (`versionsByTarget`): the view edits (`setBounds`, `reparentComponents`, `reorderComponents`, `setBendpoints`) and `setConnectionEnds` found the version of each target of their inverse by a walk over all versions.
- **A target named twice** (`refuseTwice`): a `delete` and a `restore` refuse it before they read, with `400 InvalidObject` ("The delete names view x twice"), as `move` and the view edits did; `move` uses the same function now. A restore is the inverse of a delete, whose inverse names each target once.
- **The items inside carried objects** (`apps/app-api/src/models/operation-size.ts`, new): before it reads, the editor counts the items of every list inside an object with an `eClass` (the objects of a restore, paste, `addComponents`, and `replaceModel`), at any depth and over all of them, and refuses more than `MAX_OPERATION_ITEMS` with `400 InvalidObject`. The walk does not recurse.
- **Records** (`operations-contract.ts`, `read-contract.ts`): `targetPositions` of a restore and of `addComponents`, and `positions`, take at most `MAX_OPERATION_ITEMS` keys (`maxProperties`); the appearance defaults' `fillColours` and `figures`, by class, at most 1,000. The contract test found the last two.
- **An inverse larger than an operation** is refused with `413 RequestTooLarge` before anything is written (`assertInverse`), where it was `500 StoredModelInvalid`, or, for the lists inside carried objects, stored with an inverse that the route would refuse.
- **The contract test** (`apps/app-api/test/request-limits.test.ts`) also fails for a record without `maxProperties` and for an object open to any key other than the objects of the model that an operation carries; new route tests refuse a record above its keys, carried items above the limit (and pass at it), and a delete or restore that names a target twice, each before any HealthyData call.
- **`apps/app-api/test/operation-cost.performance.ts`** (new, a performance file): the app-api's own time (`Server-Timing` total less its HealthyData calls) for 4,000 items of `duplicate`, `restore`, and `addComponents` stays below eight times that for 1,000; the delete of an element with 100,001 properties is refused with `413 RequestTooLarge` and writes nothing. **`apps/app-api/test/versions.test.ts`** (new): the versions of all objects of Archisurance, with metadata, properties, a feature, and bendpoints, are those of each alone. **`packages/model-rdf/test/iris.test.ts`:** `ownersOf`.
- **`scripts/lib/mutants.mjs`:** the three mutants of the places that a restore and a duplicate give at the end of a list (`position-restore-count`, `position-restore-target-count`, `position-duplicate-count`) become one of `ListPlaces` (`position-list-end-count`), which `positions-after-gap.test.ts` kills in all three; the mutants of `move` and `reparentComponents` count two occurrences of their text where there were three.
- **The generated client** (`packages/app-api-client`): `maxProperties` and the description of `ModelObjectJson`.
- **Documents:** ADR-0014 ("No edit is stored without an inverse", the errors table, "The limits of an operation"), ADR-0010 (the number of items), `docs/testing.md` (the new performance file).

## Choices

- **The inverse that does not fit is refused with `413 RequestTooLarge`;** the limit does not follow the budget. The limit is part of the contract from which the clients are generated, and the budget is the installation's. `RequestTooLarge` is the code of a change larger than the storage takes in one request, which the editing package already counts as a refusal; a new code would add to the contract and to the web without saying more.
- **The items inside carried objects count together, against `MAX_OPERATION_ITEMS`,** at runtime, not by a schema: a schema that bounded the lists at every level would refer to itself, and the request's validator, which runs before the limit on nesting, would recurse as deep as the objects nest. 100,000 holds within the default budget, as an item takes three triples at least.
- **A restore refuses a target named twice too;** `duplicate` still takes one element several times, as each is a copy with an ID of its own.

## Validation

- Measured before the change with `operation-cost.performance.ts`: 4,000 items cost 15.7 (`duplicate`), 14.8 (`restore`), and 20.5 (`addComponents`) times the app-api's own time for 1,000; after it 2.9, 2.0, and 4.0 times.
- Mutations: the source of the editor as on `main` fails the three linear-growth tests; without the size check of the inverse, the delete of the large element is stored (`200`); without `refuseTwice` in delete and restore, and without the size check of the request, their route tests fail; `ownersOf` that returns the subject alone fails `versions.test.ts`; a record without `maxProperties` fails the contract test.
- Targeted: 25 test files of the operations in `apps/app-api` (342 tests), `request-limits.test.ts`, `versions.test.ts`, and `packages/model-rdf/test/iris.test.ts`.
- `pnpm generate:check`, `pnpm docs:check`, ESLint and Prettier on the changed files, and the type checks of `apps/app-api` and `packages/model-rdf`: clean.
- `pnpm check`: clean (358 unit test files, 5,201 tests; the 7 performance files with the new one, 24 tests). A first run failed on `scripts/lib/mutants.test.mjs`, whose texts this change moved; the list is updated, and `pnpm mutants position-list-end-count position-move-count position-reparent-count` kills all three.
- Smoke stack with HealthyData at `f6071c6` (`origin/main`): `pnpm smoke:integration` 163 of 163 steps; GUI `editing.spec.ts` and `clipboard.spec.ts` (delete and its undo, duplicate, copy and paste) 23 passed.
- Not run: the rest of the GUI suite, which CI runs.

## Known limitations

- `move`, `reparentComponents`, and `setConnectionEnds` still place every object at the end of its list by a walk over the list, so a move of many objects into one folder grows with the square of their number ([#426](https://github.com/SynArch-NL/WebArchi/issues/426)); and `addComponents` finds the view of each component through the components it is nested in ([#427](https://github.com/SynArch-NL/WebArchi/issues/427)). Not part of this issue.
- The smaller limits (1,000 bendpoints of a connection, 1,000 operations in a compound) are still asked of an inverse by the contract alone, as `500 StoredModelInvalid`; the review fixes answer them with `413` (`commit-summary-359-review-fixes.md`).
- Found by the review: the later operations of a compound read the pending changes of the earlier ones by a walk over all of them, for every subject they read, so a compound grows with the square of its items ([#425](https://github.com/SynArch-NL/WebArchi/issues/425)).
