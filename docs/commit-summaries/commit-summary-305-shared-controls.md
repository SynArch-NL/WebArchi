# Commit summary: a control that holds a rule is one module for both shells (#305)

Closes #305.

## Scope

The classic and the touch shell share the editing logic, but each had its own copy of the rules inside its controls, and four fixes had reached one copy only. This workset moves those rules into modules that both shells use, each with its own markup around them, removes the four differences, and lets every modal dialog open through `useModalDialog`.

What the review found at `1d6aafd` still held on `main`, each shown by a test that failed first, with one correction: the two virtual lists had keys for their rows, but got a new function for them in every render, which is what the view picker's fix (#280) had removed there.

Not included: the keys and menus of a view (#306), the touch shell's own matching and reading (#307), and the status block of the library, which the issue names without a defect and leaves out of its scope (#563).

## Changes

- `apps/web/src/model/wholeNumber.ts`: what a number field takes, whole numbers only and the nearest bound beyond the limits. The classic `SpinnerControl` rounded `1.9` to 2 and read `1e2` as 100; it now refuses both, as the touch shell's `NumberInput` did.
- `apps/web/src/model/colourPicker.ts`: `useColourPicker`, the browser's colour picker behind a swatch, for the four places that listened to it by hand: the colours of the style in both shells, and the model's default colours in both.
- `apps/web/src/editing/EditingContext.tsx`: `EditingRevision.takenBack` grows when an edit came to nothing: it was not made, for whatever reason, or Undo took it back. The swatches follow it, and so does the classic number field, which kept a refused number, and did not send the same number again, by the same cause.
- `apps/web/src/model/searchFilter.ts`: the filter of the search over a model for both shells: its options with their texts and what choosing them does, the property keys with their failed read, the specializations, Archi's reset, the count of what is chosen, and the delay of a typed text. `SearchBar.tsx`, `TreePanel.tsx`, and `ModelSearch.tsx` draw them.
- `apps/web/src/model/rowKeys.ts`: `useRowKeys`, one function for the keys of a virtual list's rows until a key or their order changes, so that the virtualiser does not lay out every row at each render and scroll. The search over the model, the add picker, and the view picker use it. The classic shell's tree gives the virtualiser no such function, so it had no defect; a test keeps it so.
- The eight dialogs with an opening of their own call `useModalDialog`: `ConfirmDialog`, `FontDialog`, `ImageGalleryDialog`, `PropertiesManager`, `SpecializationsManager`, `NewModelFromTemplateDialog`, `TemplateManagerDialog`, and New Multiple… of the Properties tab. The lint rule that refuses `showModal(` elsewhere exists since #332; its list in `eslint-suppressions.json` is now empty, and `FontDialog` leaves the list of long functions (`scripts/lib/lint-listing.test.mjs`: 0 and 80).
- `AGENTS.md` ("Reviews on the pull request"): a review fix to a control names its counterpart in the other shell and changes it, or says why not. ADR-0020 says that the rule of a control is one module; `docs/testing.md` names the new steps of the GUI suite.

## What a user sees

- Classic shell: a number field gives the stored number back for `1.9` or `1e2`; a swatch and a number field show the stored value again after an edit that was refused, and the same number can be sent again; New Multiple… gives the focus back to what opened it.
- Touch shell: the property keys that could not be read say why, and are read again when their group opens again; the swatch of a default colour shows the stored colour after a refused edit; a swatch keeps the chosen colour until the read after the edit, where it showed the old colour for that moment; and a refused read of property keys that were read before shows the error instead of the old keys, as the classic shell does.
- Both shells: a choice under way in an open colour picker is not lost when another edit is refused meanwhile.

## Archi sources

Nothing is ported anew. The modules keep the rules ported before from `ColorChooser`, the spinners of the property sections (`OpacityComposite`, `LegendSection`), and `SearchWidget` (`archi-master/com.archimatetool.editor/src/com/archimatetool/editor/`). No new deviation from Archi.

## Tests

- In both shells: a fraction and an exponent refused and the stored opacity shown again, the stored colour and opacity after a refused edit, and the chosen colour kept until the read (`appearance.test.tsx`, `touchStyle.test.tsx`); the property keys that cannot be read (`search.test.tsx`, `touchModel.test.tsx`); the rows of the virtual lists laid out once over scrolls and renders (`virtualLists.test.tsx`: the classic tree, and the touch shell's search, add picker, and view picker). The default colours of the touch shell are in `touchTools.test.tsx`.
- The shared modules by themselves: `wholeNumber.test.ts`, `colourPicker.test.tsx`, and `useRowKeys` in `virtualLists.test.tsx`. `propertiesTab.test.tsx` holds the focus after New Multiple….
- GUI suite: `keepsTheStoredStyle` (`tests/gui/support.ts`) asks both shells in the browser for the number and the refused colour, in the first flows of `formatting.spec.ts` and `touch-shell-style.spec.ts`.
- Mutations, each of which fails the tests named: the number rounded again (both shells); the swatch without `takenBack` (both), or with `revision` in its place (both); a refusal or an undo that does not count; the number field without `takenBack`; the choice under way not guarded; the failed read of the keys ignored (both); a key function made in each render, in the search, the add picker, the view picker, and the classic tree; the focus not given back by the dialog hook.

## Validation

- `pnpm check` passed: 5,855 unit tests passed and 2 skipped, and the 32 performance tests passed.
- The smoke stack on Trilibre `main` at `0c7ab0c`: `pnpm smoke:integration` passed its 169 steps.
- The GUI specs of the controls changed, on the same stack: `formatting`, `search`, `properties-manager`, `images`, `specializations`, `templates`, and `touch-shell-style`, `touch-shell-model`, `touch-shell-picker`, `touch-shell-tools`, and `touch-shell-many-views`. 54 tests passed; one is skipped, the drag out of the folder view, which a phone does not have.
- Not run: the rest of the GUI suite, which CI runs, and any browser but Chromium.

## Known limitations and follow-up

- A text field of both shells and the touch shell's number field (`model/draft.ts`) still follow `revision`, so they show the old value for the moment between an edit that was made and its read, and keep the text of an edit whose refusal reads nothing again. The classic number field does neither, so the two number fields still differ (corrected by the review of pull request #555, whose fixes remove the difference).
- When the property keys cannot be read, New Multiple… says in both shells that the model has none (#562).
- The focus of a row that scrolls out of sight in the search and the add picker is #282.
