# Commit summary: the second review fixes of the text check of whole models (#445)

## Scope

The fixes of the second round of the agent's own review of pull request #454 (issue #445), after the first review fixes (`commit-summary-445-review-fixes.md`).

The review: reviewer agents per angle (correctness, security and tests, documentation and the rules of the repository), then an agent that tried to refute every finding. Seven candidates; after the refutation, three findings hold (all P3) and four were refuted (a path that would answer 500 for `InvalidText`, which every caller maps to 400; a model or template stored with such a text left without a way out, which ADR-0014 records deliberately; the walk making the mapping of the largest model too slow, measured within its budget; the walk missing a stored text or throwing on a hostile `replaceModel`).

## The findings and what changed

- **Save As Template of a model with such a text named the object by an ID of the discarded copy (P3).** Save As Template copies the stored model with new IDs before the mapping asks its texts, so the refusal named an object that the model does not have, and the user could not find the text that an edit repairs. A new model from a stored template had the same defect. `checkStoredText` in `apps/app-api/src/models/templates.ts` asks the stored model or template (`firstNonXmlText`) before the copy, in `saveModel` and in `newModel`, and refuses it as `InvalidText` naming the object by its stored ID and the field. Not chosen: mapping the copy's new ID back to the stored one, which needs the map of every ID that `withNewIds` and `modelFromTemplate` give.
- **The descriptions of `POST /api/templates` and `POST /api/models` did not name their 400 `InvalidText` (P3).** Both name it now, with the object named by its ID in the model or the template; the OpenAPI document and the client are regenerated.
- **No test held the walk into the model's metadata (P3).** The metadata is the one contained feature that is no list, and no operation edits it. `packages/model-rdf/test/xml-text.test.ts` now holds a key of a metadata entry with U+0001, named as `metadata.entries[1].key` of the model, both by `firstNonXmlText` and by the refusal of `modelToTriples`.

## Validation

- New tests: `apps/app-api/test/templates.test.ts` (a model and a template stored with U+0001 in the name of View1, as an earlier version could store them: Save As Template and a new model from the template answer 400 `InvalidText` naming `id-9e7f2e0dbf484497b1e0f3937033e5cb`, the stored ID); the metadata case above.
- Mutations: without the check in `saveModel`, or without it in `newModel` alone, the new route test fails (the message names a new ID); with the walk into a single contained object replaced by none, the metadata test fails.
- `pnpm check`: passed after the last change to code (375 test files, 5,464 tests, 2 skipped; the performance suite 24 of 24).
- `pnpm generate:check` is part of `pnpm check`: the regenerated client equals its generator's output.
- No smoke run in this round: no stack test was made, so no HealthyData commit was used; the smoke suite runs in the pull request's CI.

## Known limitations and follow-up

- No length bound is added for texts; that is #354.
