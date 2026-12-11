# Commit summary: the second review fixes of the proof of a restored content (#488)

## Scope

The fixes of the second round of the agent's own review of the pull request of issue #488 (a `replaceModel` above the capacity budget restores a content that the model held, or is refused). The review had reviewers per angle (correctness, security, tests, documentation) and a refutation of every candidate finding; one finding held after it (P3, tests). The behaviour at the head was correct; the finding asked for tests that pin it. No code changed.

## Findings and changes

- **tests-1 (P3): no test covered the images or the unmappable branch of `restoredVersion`** (`apps/app-api/src/models/model-replacement.ts`). Two mutations passed every related test: signing the mapping without the stored images, and rethrowing the `ModelRdfError` of a stored model that the mapping refuses in place of giving no proof. Fixed with two route tests in `apps/app-api/test/replace-model-budget.test.ts`:
  - A model of 4,000 actors above a budget of 20,000 triples, stored with three images: the import of a file of one actor is written, and its undo (above the budget, its images back), its redo, and its undo again are written; a `replaceModel` within the budget that takes one image away and gives another other bytes has an inverse that brings both back, refused (`413` `ModelAboveCapacity`) when one image comes back with other bytes, and written as it is, after which every image has its bytes again.
  - A model of 4,000 actors above the budget, stored with a name that a model file cannot hold (as an earlier version could store it, issue #445): an import into it is refused (`400` `InvalidText`, as ADR-0014 asks of the stored texts too); a `replaceModel` within the budget without that text is written, and its inverse carries no `restores`; that inverse, above the budget, is refused by its count (`413` `ModelAboveCapacity`).
- Mutations: `images: new Map()` in `restoredVersion` fails the first test (the undo of the import, `413`); rethrowing the `ModelRdfError` fails the second (the `replaceModel`, `500`). Both pass with the head's code.

## Findings not fixed

None.

## Validation

- Targeted: the app-api's `replace-model-budget` and `restore-proof` tests passed (15 tests); ESLint and Prettier on the changed test.
- `pnpm check`: passed (383 test files, 5,652 tests passed and 2 skipped; the scripts' 7 files, 32 tests; lint, formatting, types, dependency-cruiser, `pnpm docs:check`, and `pnpm generate:check`).
- No smoke run in this round, as no code changed; the pull request's CI runs the smoke suite and the whole GUI suite. The last smoke run of the branch used HealthyData at `7befee5649575969492edeeb7a3d47a11d9b09bf`.

## Known limitations and follow-up

- Those of the earlier summaries stand.
