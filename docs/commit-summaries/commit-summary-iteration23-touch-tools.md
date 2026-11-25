# Commit summary: the model's tools in the touch shell (iteration 23, T8, workset 2)

## Scope

This is the second workset of #176 (T8). It builds on the shared logic of the first (`commit-summary-iteration23-tools-logic.md`).

With it, the touch shell has the model's tools of the classic shell (`docs/touch-shell-plan.md` §2.7):

- Find/Replace;
- the Validator;
- the hints;
- the Properties Manager and the Specializations Manager, with their images;
- the model's appearance defaults and ARM settings.

## Changes

- **`⋯` in the bar** gets these entries:
  - `Find/Replace in View…` (with a view open) and `Find/Replace in Model…`;
  - `Validate Model`;
  - for an editor, `Properties Manager…` and `Specializations Manager…`.
- **Find/Replace** is the classic shell's dialog (`dialog/FindReplaceDialog.tsx`):
  - In a view (`TouchView.tsx`), its matches are selected and shown. Ctrl+F opens it there.
  - In the model (`TouchModel.tsx`, `useModelFind`), a match shows its sheet. Find goes on from the object whose sheet shows, or else from the match shown last.
  - The dialog and the managers stand in React Aria's top layer (`data-react-aria-top-layer`), so a sheet, which leaves the rest of the page inert, leaves them usable. They are rendered into the page's body above the sheets, as the fixed shell holds its own stacking.
  - Both close when the model closes, as the workbench closes its own.
- **The Validator's sheet** (`touch/ValidatorSheet.tsx`, new):
  - It validates when `Validate Model` opens it and on `Validate`, with the rules of `Rules…` (`dialog/ValidatorPreferences.tsx`).
  - It shows the issues by category, or OK. An issue's `Explanation` shows Archi's explanation.
  - A tap on an issue shows its object: a concept's sheet, a view opened, or a component selected in its view. The open model selects that component once the view opens.
  - An object that left the model says so: a concept's is read before its sheet shows.
  - After a validation, its count stands beside `⤢`, with the icon of the highest level among the issues, and opens the sheet.
- **"About this type"** (`touch/AboutType.tsx`, new) is the hint of the class, or of an ArchiMate view's viewpoint. It loads when asked for, in the details of a concept, a view, a view's own object, a folder, and the model.
- **The managers** (`dialog/ManagerDialogs.tsx`) open from `⋯`. They also open from the details:
  - `Open Specializations Manager...` under a concept's specialization;
  - `Manage...` among the properties.

  Their images come from the gallery, with a file from the device.
- **The model's sheet** (`touch/ModelSettings.tsx`, new) gets two parts, each change one edit of the model:
  - its ARM settings: the flags, each when it applies, and the three lists of relationship types;
  - its appearance defaults: the colours in Archi's groups, a group open at a time, each with the device's colour picker and `Default`; "Derive element line colours from fill colours"; and the default figures.
- **`Section`** moves from `ObjectDetails.tsx` to `ObjectFields.tsx`, so that the model's settings need no import back into the details.
- **Texts:** `touch.tools`, `touch.validator`, `touch.about`, `touch.settings`.
- **Documents:** `docs/testing.md`.

## Deviations from Archi and the classic shell

- **The Validator is a sheet** with a list per category, where the classic shell has a docked panel with a sortable tree grid. The columns' sort is left out; the categories keep Archi's order.
- **The hint shows in the details,** folded until asked for, where the classic shell's Hints panel follows the selection.
- **A match of Find/Replace in the model shows its sheet,** where the classic shell selects it in the model tree.

## Archi sources

Nothing is newly ported. The touch shell uses the shared code of the first workset, whose headers name Archi's sources.

## The agent's review before the pull request

The agent's own review at high effort ran on both worksets before they were committed. Each finding was first refuted where possible. These were fixed in this workset:

1. **Find/Replace in the model could not get past the first match.** A match closed the dialog to show a sheet that left `⋯` inert, and once the sheet closed, Find started again from nothing. The dialog now stays usable over the sheet in React Aria's top layer, and Find goes on from the sheet's object or the match shown last.
2. **`Validate Model` showed the cached result.** It now validates again, as the classic shell's does.
3. **Find/Replace and a manager stayed open after the model closed,** and showed for the next one. They now close with the model.
4. **An issue of a concept deleted since opened a sheet that failed to read.** The concept is now read first, and the sheet says that it left the model.
5. **An open manager moved between the model and a sheet as the sheet opened and closed,** losing its working copy. It now stays in the top layer.
6. **The count's icon was a warning for any issues.** It now shows the highest level.
7. **The summaries held placeholders.** They are filled in.
8. **Tests were missing:** Find going on in the model, and an issue whose object left the model.
9. **Two comments did not match the code** (`AboutType.tsx`, `ModelDetails`).
10. **Tidying:** the moved chooser's CSS comment, which the first workset left behind, a re-export of `Section`, and two things named `ModelSettings`.

## Validation

- **`pnpm check`** passed:
  - 3100 unit tests, with 1 skipped, in 267 files, and the performance tests;
  - the new `apps/web/test/touchTools.test.tsx`, which covers:
    - the tools in `⋯`;
    - the Validator's sheet, its count, and an issue that shows its object, or says that it left;
    - Find in the model going on, match after match;
    - "About this type";
    - the model's ARM settings and a default colour;
    - the Properties Manager.
- **The smoke stack**, with HealthyData at `origin/main` `2bd69b6` and the build fix of #196 in the tree, not in this commit:
  - **The new `touch-shell-tools.spec.ts`** passed, 9 of 9, in the three touch projects. Its first run showed that the Find/Replace dialog lay under a sheet, out of reach; it now lies over it (see the changes).
  - **The integration smoke suite** passed 151 of 151 steps.
  - **The full GUI suite** had 177 passed and 4 skipped.

## Limitations and follow-up

- The Validator's sheet has no sort of its columns, and selects one issue at a time, as the classic panel does.
- The Find/Replace dialog keeps the classic shell's layout, which a phone shows over the sheet; a layout for a phone is follow-up with T11's check of every function.
