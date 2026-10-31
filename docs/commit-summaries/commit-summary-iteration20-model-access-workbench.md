# Commit summary: iteration 20, workset 8b, the GUI slice `model-access` in the workbench

## Scope

Workset 8b of iteration 20 (end-user authentication, authorization, and HTTPS; ADR-0016; the plan's section 2.6, the slice `model-access`, its workbench half), on branch `iteration20`, the ninth workset of pull request B, on the library half of workset 8a: a reader's workbench shows the model and refuses every change with one message, an editor edits, and only an owner saves the model as a template; a user who loses access while the model is open is sent back to the library with a message. The web decides nothing of its own: `canEdit` and `isOwner` follow `access.role` on the model's details, and the refusal of the app-api (`403`) is what sends the user out (AGENTS.md).

## The slice (development agreements §11)

1. **Screen intent.** The workbench as a reader: everything readable (the tree, the views, the properties, the analysis, the search), nothing changeable, and the reason said once when a change is tried; the workbench as an editor unchanged; "Save As Template..." for an owner only. Losing access while open: the next read that meets `403` or `404` on the model takes the user to the library with "You no longer have access to {name}." Archi has no counterpart (its files are the user's own); the texts are the web's own.
2. **Information architecture.** No palette for a reader; the tree's and the view's menus without their edit entries; the Properties panel's fields disabled (the Analysis tab stays as it is); the edit keys (Delete, F2, cut, paste, arrows that move, the drawing gestures) answer with the notice "You may read this model, not change it."; the library's notice after lost access, dismissed by the next navigation.
3. **Contract matrix.** `access` on `GET /api/models/:modelId` (workset 6a); `403`/`404` on every read of the model (worksets 6a and 6b). Nothing new.
4. **App-api slice.** None needed.
5. **Mock/fixture slice.** The fixture server's model answers carry `access`; the tests override the role per test; `refused()` from the handlers serves the `403`.
6. **GUI slice.** `WorkbenchContext`, `EditingContext`, `Workbench`, the tree's menu and rows, the Properties panel, the Find/Replace dialog, the view editor and its menu, `lostAccess.ts`.
7. **Validation:** below.

## Refinement of this workset

- **One gate, not many checks.** Every change of the model runs through `EditingContext.run`; with `canEdit` false it does nothing but show the notice, so a gesture that slips past the hidden menus (a key, a drop, a draw) is still refused with the same text. The menus, the palette, and the disabled fields are the visible half; the gate is the half that holds.
- **The role is read from the model, not kept.** `canEdit` is `access.role` of `editor` or `owner`; `isOwner` is `owner`; a model without `access` (an older fixture, the tests of the editor) is editable, so nothing that worked before changes.
- **Losing access is noticed, not polled.** The model's query is read again when the window regains focus (`refetchOnWindowFocus: 'always'`) and when any read of the model answers `403`; a `403` or `404` on the model itself marks the loss, drops the model's queries from the cache (so a model opened again later is read fresh), and navigates to the library. GET routes have no side effects (AGENTS.md); no timer asks the app-api.
- **The `403` of an edit is a reread, not an error.** An operation refused with `403` rereads the model, so the user whose role was lowered while editing sees the workbench become read-only (or the way out) instead of a failure dialog.
- **"Save As Template..." is the owner's** (`{ model: 'owner' }` on the app-api), so the tree's menu shows it to an owner only; an editor who could not use it does not see it.

## Changes

- `apps/web/src/workbench/WorkbenchContext.tsx`: `ModelAccess`, `access`, `canEdit`, `isOwner` in the context; the provider passes `canEdit` to `EditingProvider`.
- `apps/web/src/editing/EditingContext.tsx`: `canEdit`; `run` refuses with `t('workbench.readOnly')`; `notice` exposed; a `403` on an operation rereads the model.
- `apps/web/src/workbench/Workbench.tsx`: the model read again on focus and on a `403` of its reads; the way out on `403`/`404` of the model (`markLostAccess`, the cache cleared, the library); `access` into the context. New `apps/web/src/library/lostAccess.ts` (`markLostAccess`, `takeLostAccess`); the library shows the notice (workset 8a's `ModelLibrary.tsx`).
- `apps/web/src/workbench/tree/treeMenu.ts` and `TreeRows.tsx`: the entries by `canEdit` and `isOwner`; the edit actions on keys refused with the notice. `properties/PropertiesPanel.tsx` and its CSS: the fields in a disabled `fieldset` for a reader; `properties/edits.ts`: the edits gated. `FindReplaceDialog.tsx`: Replace for an editor only. `views/ViewEditor.tsx` and `views/viewMenu.ts`: no palette, the view's menu without its edit entries, the edit keys and the label edit refused with the notice.
- `packages/texts/src/en.ts`: `workbench.readOnly`, `library.lostAccess`.
- Tests: new `apps/web/test/readOnly.test.tsx` (three tests: a reader's workbench without the palette, the edit entries, with disabled fields and the Delete key refused; "Save As Template..." for an owner and not for an editor, who sees Delete and Rename...; the way back to the library when the model answers `403`). New `tests/gui/specs/read-only.spec.ts` (a user made for the test, given `reader` on an imported model, signs in and opens a view without the palette and the edits, Delete refused; the admin takes the grant away, and the reader is sent to the library with the message).
- GUI tests fixed by the stack run (above): `tests/gui/support.ts` (`closeFolders`), `acceptance.spec.ts`, `diagram-editing.spec.ts`, `session.spec.ts`, `access.spec.ts`, `read-only.spec.ts`.
- Documentation: `docs/testing.md` (the GUI test), `docs/todo.md`.

## Archi sources

None: Archi has no users or grants.

## Validation

- `pnpm typecheck`, `eslint` on `apps/web` and `tests/gui`, `pnpm format:check`: clean. `vitest run apps/web` on 2026-10-31: 372 tests in 42 files pass, the three read-only tests included.
- The stack run of worksets 7, 8a, and 8b on 2026-10-31 (HealthyData `main` `7a96e79`, checked with `pnpm healthydata:check test`; the smoke stack rebuilt from this tree): 135 of 135 smoke steps. The first GUI run ended with 104 of 109 tests and five findings, all in the tests and none in the web:
  - `session.spec.ts`: "Sign Out" also matched "Sign Out Everywhere" (`exact: true`);
  - `read-only.spec.ts`: the view's locator matched every `svg` of the figures (the canvas is `> svg`), and the focus event that makes the model read again was dispatched on the document, where TanStack Query does not listen (the window);
  - `access.spec.ts`: the user's bearer login carried the admin's cookie, because `playwright.request.newContext` takes the test's storage state unless told otherwise, and the app-api refused the cookie mutation without the web's origin (`403 CrossOrigin`), as it should; the context now starts without a storage state;
  - `acceptance.spec.ts` and `diagram-editing.spec.ts`: both look for a new element in the Business folder of the tree while the long Actors folder is open; the tree is virtualised, and since the header of workset 7 the row falls just outside the rendered rows. Both now close the Actors folder first (`closeFolders` in `tests/gui/support.ts`), as the acceptance test already closes Views for the same reason. "Link to Editor" is off by default, as in Archi, so the tree does not scroll to a renamed element by itself.
  The five tests pass alone after the fixes (4 of 5, then the fifth after the focus event moved to the window).
- The full GUI suite on the same stack after the fixes, 2026-10-31 12:30 to 12:49: 109 of 109 tests (the session, access, and read-only flows included).

## Known limitations and follow-up

- The third read-only test prints `Error: socket hang up` once: happy-dom's fetch reports the request that TanStack Query aborts when the model's queries are dropped from the cache. It is noise, not a failure; a browser aborts silently.
- A reader's view still shows the selection handles of a figure; moving them is refused with the notice. Hiding the handles for a reader is cosmetic and left out.
- A lowered role (owner to editor, editor to reader) is seen on the next read of the model: on focus, after a `403`, or when the model is opened again. Someone who keeps editing without leaving the window sees the refusal on their next change.
