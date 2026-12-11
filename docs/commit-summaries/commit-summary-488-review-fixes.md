# Commit summary: the review fixes of the proof of a restored content (#488)

## Scope

The fixes of the agent's own review of the pull request of issue #488 (a `replaceModel` above the capacity budget restores a content that the model held, or is refused). The review had reviewers per angle (correctness, security, tests, documentation) and a refutation of every candidate finding; two candidate findings came out of it, and both held after it (one P1, one P3); none was refuted.

## Findings and changes

- **correctness-1 (P1): the proof signed the version of the stored triples, which the mapping of the restored content does not reproduce once a delete or a move has touched the model.** A stored list keeps the gaps and the order of places that deletes and moves leave (`positions` of `objectsToTriples`), while the reading process maps the content of an inverse whole, numbering each list from 0; so after any delete or move the proof named a version that no content had, and the undo of an import into a model above the budget was refused (`413` `ModelAboveCapacity`), and so was the inverse of a `replaceModel` written over such a model. Fixed: `restoredVersion` of `apps/app-api/src/models/model-replacement.ts` gives the version of the mapping of the stored model whole, with its images, the very mapping that `replaceContent` makes of the content that the inverse carries; `inversePartsOf` gives it with the other parts of the inverse, and `inverseOf` of `apps/app-api/src/models/model-import.ts` signs it, for the imports (`importModel`, `importCsv`) and for `replaceModel` alike, so every place that signs a version now signs the one that the comparison computes. A stored model that the mapping cannot map gets no proof, as its content would be refused anyway. The comparison is unchanged; a dry run builds the same inverse. The security properties stay: the client still cannot choose the signed version (it is computed from the stored model that the app-api read), the MAC still binds the model's IRI, and only the version leaves the thread of the requests. This also lifts the limit that the first summary named for a model stored by an earlier version, as both sides now map the model of today. The cost is a mapping of the stored model where a hash of its triples was: about 200 ms in place of 130 ms for 200,000 triples, on the thread of the requests for an import (beside the seconds of the merge), and in the reading process for a `replaceModel`.
- **security-1 (P3): the test's comment claimed a proof of another model and a stale proof, which it did not send.** Fixed by sending both through the route: the test app takes the keys of the proofs (`restoreKeys` of `apps/app-api/test/operations-app.ts`), so the test signs, under the app's own key, a proof of model `m2` for the very version that the undo of `m1` names, and `m1` refuses it (a control shows that the same signature for `m1` is the proof that the inverse carries); and after the undo and a rename, the proof of the content before the rename is sent with the renamed content and the current `expected`, and is refused, while the same proof with the content that it names is written.
- Documents: ADR-0010, "The work of reading an upload", says which version the proof signs and why, and its limits name the gaps, the earlier version, the model that cannot be mapped, and the cost. The first summary, `commit-summary-488-replace-capacity.md`, says under its limits that the gap case was missing there and is fixed here.

## Findings not fixed

None.

## Tests

- `apps/app-api/test/replace-model-budget.test.ts`: in a model of 4,000 actors above a budget of 20,000 triples, after a delete, after a move to another folder, and after a move away and back that puts the business folder in another order, the import of a file of one actor is written, and its undo, its redo, and its undo again are written; and a plain `replaceModel` within the budget, written over the model after a delete, has an inverse that is written above the budget. All four failed on the head before the fix (`413` `ModelAboveCapacity`). The held test sends the proof of another model and the stale proof (above).
- Mutations: the MAC without the model's IRI fails the held test on the proof of another model; the proven version not compared with the mapped content fails it on the stale proof alone (with the other refusals taken out of the loop) as on the content that differs.

## Validation

- Targeted: the app-api's `replace-model-budget`, `restore-proof`, `import-into-model`, `csv-routes`, and `operations-undo.property` tests passed (32 tests); ESLint and the type check on the changed files.
- `pnpm check`: passed (383 test files, 5,650 tests passed and 2 skipped; the scripts' 7 files, 32 tests; lint, formatting, types, dependency-cruiser, `pnpm docs:check`, and `pnpm generate:check`).
- Smoke stack, fresh, with HealthyData at `7befee5649575969492edeeb7a3d47a11d9b09bf` (`origin/main`, checked by `pnpm healthydata:check`): `pnpm smoke:integration` passed all 169 steps, the operations smoke's undo, redo, and undo again of the model import and the CSV import included. No GUI spec was run locally. The pull request's CI runs the smoke suite and the whole GUI suite again.

## Known limitations and follow-up

- A stored model that the mapping of today cannot map gets no proof, so its undo above the budget is refused (ADR-0010).
- The others of the first summary stand.
