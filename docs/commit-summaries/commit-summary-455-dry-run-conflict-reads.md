# Commit summary: a dry run refused as a conflict reads the model again, as its notice says (#455)

## Scope

Issue #455: a dry run that the app-api refused as a conflict (the reconnect's dry run in a view, the dry run of a delete in a view or in the model tree, the dry run of an image chosen in a gallery) showed the notice of a refused edit, which says that the model has been read again, but read nothing again. The view and the model tree kept what they showed until the next read. Every dry run that the web sends now reads again what a refused edit reads again, so that the notice, which stays the edit's, says what happened.

## Changes

- `apps/web/src/editing/EditingContext.tsx`: the conditions under which a failed edit reads the whole model again (a refusal with `409` or `404`, a `403`, and an outcome that is not known) are one function, `rereadsAfter`, used by the command stack as before and now also by `dryRun` (`check`): a dry run that fails under those conditions reads the model again (`reread`) and rejects with the same error, which its caller reports with `report` as before.
- `apps/web/src/editing/imageChoice.ts`: `imageEdit` takes the editing's `dryRun` in place of the model's ID and sends the dry run of its `addImage` through it, so that a refusal (`409` `ObjectExists` when another image took the path, `404` `ModelNotFound`) reads the model again too. The dry run now also waits for the edits handed over before it, as the other dry runs do since #449; an `addImage` names no versions, so moving it on over the own edits changes nothing.
- The callers of `imageEdit`: `useImageEdit` (`apps/web/src/views/styleControls.ts`) and the Specializations Manager (`apps/web/src/dialog/SpecializationsManager.tsx`) pass `dryRun`. The model's ID that `useImageEdit`, `useImageObjectStyle`, and `useImageStyle` took only for `imageEdit` is gone, with its passing in `apps/web/src/touch/StyleFields.tsx`, `apps/web/src/workbench/properties/componentSections.tsx`, and `apps/web/src/workbench/properties/figureImageSections.tsx`.
- The dry runs of the reconnect (`apps/web/src/views/connectionEdits.ts`) and of the deletes (`apps/web/src/editing/deletes.ts`, called by the model tree and the touch shell's object sheet through `useDelete`, and by Delete from Model in a view in both shells through `viewEdits.ts`) already went through `dryRun`; they are unchanged and get the reads through it.
- `docs/adr/0014-operations-api.md`: a bullet beside the one of #449 records that a refused dry run reads again what the refused edit would.

## Choices

- **Chosen:** read again, as the refused edit would, in the one place every dry run goes through (`dryRun` of the editing), with the same conditions as an edit (`rereadsAfter`). The notice then needs no change, and a dry run and its edit cannot drift apart again: the conditions are one function.
- **Not chosen:** a notice of its own for a dry run that reads nothing ("the model was not read again"). The user would still work on the view that met the conflict, and the next gesture would meet the same conflict; the edit's behaviour is what the user already knows.
- **Not chosen:** reading again in each caller. It would repeat the conditions in four places, and a fifth dry run would have to remember them.

## Tests

One test per dry run, each refused as a conflict, checking the notice and the reads after it:

- `apps/web/test/editing.test.tsx`: `dryRun` refused with `409` reads the model's details again and shows the edit's notice; refused for a rule (`400`), it reads nothing again and its notice does not say so.
- `apps/web/test/views.test.tsx`: the reconnect's dry run, and the dry run of Delete from Model in the view, refused with `409`, read the model's details and the view again.
- `apps/web/test/removeAndDuplicate.test.tsx`: the dry run of a delete in the model tree, refused with `409`, reads the model's details and the open folder again; no question opens.
- `apps/web/test/touchModel.test.tsx`: the touch shell's Delete from Model in the object sheet, refused with `409`, reads the model's details and the view again.
- `apps/web/test/figureImage.test.tsx` and `apps/web/test/specializationsManager.test.tsx`: the dry run of an image's `addImage` dropped on the Image tab or chosen in the Specializations Manager, refused with `409` `ObjectExists`, reads the model (the view, and the specializations) again.

Mutation: with `check` in `EditingContext.tsx` as on `main` (no reread), all of the conflict tests above fail on their reads; the rule test passes either way, as it should.

## Validation

- Targeted: the eight affected web test files passed (212 tests); ESLint and Prettier on the changed files; the web's types.
- `pnpm check`: passed (383 test files, 5,671 tests passed and 2 skipped; the scripts' 7 files, 32 tests; lint, formatting, types, dependency-cruiser, `pnpm docs:check`, and `pnpm generate:check`).
- The smoke run (`pnpm smoke:integration` and the GUI specs `connections`, `tree`, `images`, `specializations`, and `touch-shell-model`) on a fresh smoke stack had not finished when this commit was made; its result and HealthyData commit are reported on the pull request, and the pull request's CI runs the smoke suite and the whole GUI suite.

## Known limitations and follow-up

- A dry run whose outcome is not known (no answer, or an answer that is no refusal) now reads the model again, as its notice says, but the notice also says that the view takes no change until it shows what is stored, which holds for an edit and not for a dry run, which writes nothing.
- The notice of a failure before any dry run, such as a file that cannot be an image (`ImageRefused`) or a failed read of the versions that a delete expects, is the notice of an edit whose outcome is not known ("Whether ... was done is not known ... The model has been read again"), and nothing is read again. Both were so before this change; they are other work than this issue.
