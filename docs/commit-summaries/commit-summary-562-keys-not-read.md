# Commit summary: New Multiple... says that the property keys could not be read (#562)

Closes #562.

## Scope

New Multiple... in the Properties lists the property keys of the model. When they could not be read, it said "The model has no properties yet." in both shells, as it did for a moment while they were being read. Now it says that they could not be read, with why, and offers to read them again. It says that the model has none only once that is known.

The issue asks for the other places that show an empty list for a read that failed. Every read of the web was gone through; the ones with the same defect are fixed too, and the others are under "Compared".

## Main changes

- **One component for both shells**, `apps/web/src/UntilRead.tsx` (new), stands in the place of a list until it was read once:
  - It says that the list is being read, or why it could not be, with the button Read Again of the notes (#634). A screen reader gets the first as a status and the second as an alert.
  - The message stays while the read is made again, with "Reading…" on the button, and a second press does nothing. The focus stays at the place when the button goes.
  - While the browser is offline it says so, without a button, as the browser makes the read itself once it is back.
- **The note of a later failure** (`KeptContent.tsx`) gave its button and its rule for the focus to that component. What the note itself says and does is unchanged.
- **New Multiple...** (`PropertiesTab.tsx` and the touch shell's `PropertyList.tsx`) has it, and everything but Cancel and Read Again waits until the keys are read. One new text, `properties.table.keysFailed`; every other text was in the catalogue.
- **The other lists:**
  - Manage Templates was empty after a failure. Add Template... now waits until the list is read, as the added template goes into it.
  - Save As Template took a failed read of the views for a model without views, and saved the template without thumbnails. Save now waits until the views are read.
  - Access... showed nothing when the users could not be looked for.
  - The gallery of images had the open model alone when the others could not be read.
  - Link to User had an empty chooser. The first user is now chosen also when the users come after the dialog opened.
- **What comes with the open model**, while the model itself could not be read:
  - The search of both shells said "The model has no specializations." It now says why they could not be read, as it does for the property keys (`useSpecializationOptions` in `searchFilter.ts`).
  - The Specialization field of a concept said "(none)" for a concept that has one. It now has the concept's own (`specializationsOf` in `propertyEdits.ts`).

No Archi source was ported. Archi has the whole model in memory, so its dialogs (`UserPropertiesKeySelectionDialog`, `TemplateManagerDialog`, `SaveArchimateModelAsTemplateWizard`) have no such state; the messages are WebArchi's own, and what the dialogs do with a list that was read is unchanged.

## Tests

- `apps/web/test/untilRead.test.tsx` (new, 34 tests):
  - New Multiple... in each shell: after a `503`, a `500`, a `429`, no answer, and a proxy's page with a `502` or a `200`, it shows the error and not the text for an empty model; the button, with what is added afterwards; one read for two presses, and the focus; the state while the keys are read; and the browser offline. All 20 fail with the dialogs as they were.
  - Each of the other dialogs with a failure and the button, and those that say that they read.
  - The search and the Specialization field of both shells without the model.
- `dialogCancel.test.tsx` and `searchFilter.test.tsx` follow the changed properties and result.
- 21 changes of one line, each of which takes one part of the rule away, each fail at least one test. No test holds that only the note, and not this message, makes room for itself at the lower edge of what scrolls, as the test page has no layout.
- No smoke or GUI flow is affected: none makes a first read fail, and what the dialogs show once they were read is as it was.

## Compared

Not changed, as they do not say that there is nothing:

- The suggestions for the name and the value of a property in the table: a list of suggestions has no place for a message, and typing goes on without it. New Multiple... tells of the same read.
- The panels, managers, pickers, and lists that already say why their first read failed: the Properties, the Properties Manager, the Specializations Manager, the images, the grants, the users, the library, the search's property keys, and the panels and sheets of a view. They have no button Read Again for a first failure.

## Validation

- `pnpm check` passes: 8,871 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite passes with Trilibre `main` at `fd524bf`: 174 of 174 steps. So do the GUI flows of what the change touches, `properties`, `templates`, `search`, `access`, `admin-users`, `images`, `touch-shell-sheet`, and `touch-shell-library`: 33 passed.
- Looked at in Chromium with recorded answers of the app-api, New Multiple... after a failure in both shells, in the classic one light and dark, and by the keyboard, and the messages of Manage Templates and Access.... That of Save As Template, the gallery, and Link to User is held by the component tests only.
- Not run: the rest of the GUI suite, which the pull request's CI runs, and the preview.

## Known limitations and follow-up

- The preview of a Markdown documentation stays blank when the module that draws it cannot be loaded, in both shells, and so does the preview of the thumbnail in Save As Template. Neither is a list, nor a read of the app-api.
- A later `403` or `404` for the users that Access... looks for shows nothing, as before (#596).
