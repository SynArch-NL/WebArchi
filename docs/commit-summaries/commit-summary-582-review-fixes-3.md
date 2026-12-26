# Commit summary: the third review's fixes of the moved row in the model tree (#582, #511)

Closes #582 and #511. Refs #423.

## Scope

The third review of pull request #583 looked at the fixes of the second one (`32447af4`). It left two findings, both P3 and about texts. No code changes.

## Findings

- **While other late edits still wait, a read under way hands out the state from before the edit just answered** (P3). The workbench closed with two edits waiting; a folder is being read as the first is answered. That read began before the edit, so its answer has the state from before it and takes the mark away. After the last answer the folder is marked and read again. It is so on `main` as well, and starting such a read again at every answer would bring back the second review's largest finding. The comments of `Invalidation` and `markStale` in `apps/web/src/editing/EditingContext.tsx`, and the second round's summary, say it now. What a model tree of a workbench opened again keeps after that is the open part of #423.
- **The list of the cases with more requests left out the one that the second round added** (P3). What is shown when the last late edit is answered is read once more, the library's list of models among it. The first summary names it. The second says that a read under way of the model's details or of the list of models starts again at every answer, as on `main`.

## Validation

- The tests of the editing, `pnpm docs:check`, lint, and the format check pass. The full check and the smoke run of the second round (Trilibre `0c7ab0c`) hold, as only comments and documents change.
- Not run: the smoke suite again, which runs in the pull request's CI.
