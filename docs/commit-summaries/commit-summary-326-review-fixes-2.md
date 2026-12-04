# Commit summary: the second review's fix of the IDs and files that the readers cannot handle (#326)

## Scope

The fix of the second review of pull request #371 (issue #326), the "Claude review" of the head after the first round's fixes: the full form again, with a separate pass that tried to refute every finding and ran each at the head and at `main`. Eight candidates gave one finding that held, a P2; seven were refuted. It is fixed here.

The earlier worksets are [commit-summary-326-unreadable-file-invalid.md](commit-summary-326-unreadable-file-invalid.md) and [commit-summary-326-review-fixes.md](commit-summary-326-review-fixes.md).

## Changes

**The undo of an import that took away a stored object with such an ID is taken again** (P2). The first round decided that an inverse is not asked the two rules of an ID that only an address asks (`.` and `..`; more than 200 characters), and named `replaceModel`, the inverse of an import, with the restores. The import's own check of the model followed that, but the check of the IDs that an operation adds, in `build` of `apps/app-api/src/models/operations.ts`, exempted only a `restore` and an operation that sets `restore`. A `replaceModel` writes the difference of the triples, so every object that it puts back is an added `mdl:archiId`, and that check refused it with `400` `InvalidObject`: an import with `update` that replaced the content of a view with such an object could not be undone, where `main` undid it.

- `apps/app-api/src/models/operations.ts`: `build` skips the check for a `replaceModel` too, and its comment says so. The check of the model that `replaceModel` makes itself is unchanged, so white space and half of a surrogate pair in an ID stay refused there.
- No document changes: ADR-0007 ("Which IDs an object may have", choice 4), ADR-0014 ("Undo by inverse operations" and the import into a model), and the first round's summary already said that `replaceModel` is not asked, and are right with this fix. The first round's summary is therefore not corrected; its limitation that a `replaceModel` written by hand can store such an ID, as on `main`, holds from this commit on, not from the first round's.

Comparable places: `build` is the one place where the operations ask the rule. The inverses that the operations return were listed against it: those that put an object back are `restore`, `createProfile` with `restore`, and `replaceModel` (of `importModel`, `importCsv`, and itself); the others delete, move, or set values of objects that exist, and add no `mdl:archiId`.

## Tests

`apps/app-api/test/unreadable-file.test.ts` has 52 tests, 3 more: "has an import that took its object away undone, as before", for an ID of `.`, of `..`, and of 201 characters. Three more models are seeded into the tests' storage, each with a view whose diagram object has that ID. A model file with the same view and another object in it is imported with `update: true`, which answers `200` and replaces the view's content (the export holds the file's object only); the inverse that the import returned, a `replaceModel`, answers `200`, the export holds the stored object again, and the view reads as before the import.

The existing test "takes an import, and its undo, as before" did not catch the finding: its import adds an object and removes none, so its inverse adds no `mdl:archiId`.

Mutation: without `replaceModel` in the condition of `build`, the three new tests fail with `400` `InvalidObject` at the inverse, and the other 49 pass.

## Validation

- Targeted: `apps/app-api/test/unreadable-file.test.ts` 52 of 52, and 49 of 52 with the mutation above.
- `pnpm check` passed after the change to code: the generator check, typecheck, lint, formatting, the documents, the architecture rules, 3817 unit tests with 2 skipped, and the 20 performance tests.
- On a fresh smoke stack with HealthyData at `main` `f6071c6` (`pnpm healthydata:check` confirmed it): `pnpm smoke:integration` passed, 163 of 163 steps. The GUI flow `import-model.spec.ts` passed (1 test).
- Not run: the other GUI flows, which CI runs on the pull request; the preview rollout, which follows the merge. The smoke suite has no step for a stored model with such an ID, as the first round's summary explains, so the route tests over the seeded storage are the proof.

## Known limitations and follow-up

None beyond those of the first round's summary: a stored object with such an ID stays as it is ([#372](https://github.com/SynArch-NL/WebArchi/issues/372)), and a restore or a `replaceModel` that a client writes by hand can store such an ID in a model that the client may edit, as on `main`.
