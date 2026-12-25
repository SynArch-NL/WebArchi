# Commit summary: the review fixes of the shared controls (#305)

Refs #305, pull request #555.

## Scope

The findings of the agent's own review of pull request #555 at `3349729`: 17 after the refutation, and no candidate refuted. Fifteen are fixed here; two are work for later with an issue of their own. The first six, of which the refuter found the sixth, come from one missing rule: when a control gives up what it shows for the stored value.

Trilibre: no change; its `main` was at `0c7ab0c`.

## The rule

What a swatch and a number field show around an edit is now one rule for both shells, in `apps/web/src/model/appliedValue.ts`:

- What is typed or chosen and not applied yet never gives way to a stored value.
- What was applied stays shown until the editing is at rest; then the control shows the stored value, whatever became of the edit.
- Another stored value shows at once when no edit is under way, and another object shows its own at once.
- A value typed or chosen is an edit unless it is the one applied last, or else the one stored, and nothing was asked of the editing since.

"At rest" is a new part of the editing context (`useEditingRest`): the command stack is idle, no stale read waits, and the reads after the edits are in. It replaces `takenBack` of the first commit.

## Main changes

- `apps/web/src/editing/EditingContext.tsx`: the count of `useEditingRest`, in a context of its own; `atRest` and `asked` among the actions. The reads after an edit are waited for with `readsEnded` (`apps/web/src/api/queries.ts`), also those after a refusal that reads the model again. Every notice looks whether the editing is at rest, so that an edit that never reached the stack counts too. `run`, `undo`, and `report` are `main`'s again.
- `packages/editing/src/command-stack.ts`: `asked`, the number of edits, undos, and redos handed over so far.
- `apps/web/src/model/numberField.ts`: `useNumberField`, the number field of both shells on the rule. The touch shell's `NumberInput` no longer uses `useDraft`, which keeps the text fields as they were: a long text that was refused stays in its field.
- `apps/web/src/model/colourPicker.ts`: the four pickers on the same rule. The classic Colours tab, with one picker for many items, names the item that it shows.
- `apps/web/src/views/styleControls.ts`: the key of a control names the component shown, for both shells (`controlsOf`).
- `apps/web/src/model/searchFilter.ts`: the property keys and the error of their last read, side by side.

## The findings

1. **A swatch kept a colour that is not stored, when the read brought the same colour or another object was shown.** Fixed by the rule and by the keys of `controlsOf`.
2. **The touch number field kept a number whose refusal reads nothing again.** Fixed by the rule: both fields use `useNumberField`.
3. **A read replaced the number being typed in the classic field.** Fixed by the rule. The classic field also ends a typing when it is left, as a browser reports no change for a number typed back to what it was.
4. **A read overwrote the choice in an open picker.** Fixed by the rule.
5. **A refused number, typed again before the refusal arrived, was never sent.** Fixed by the rule.
6. **Going back to the stored value before the read was not sent.** Fixed by the rule, and wider than the finding: the same value chosen again after Default or Undo, before the read, was lost in the same way.
7. **Property keys that were read disappeared when a later read failed.** Both shells show the error above the keys that are known.
8. **No test for the guard of a number being typed.** Held by the tests of the rule, for both controls.
9. **No test that a swatch follows the stored colour.** Held by the tests of the rule and by one in each shell.
10. **A reader's refused edit did not count.** Every notice counts now, which covers `useEditSelection`; a test for each of the three ways that an edit ends before the stack.
11. **No test of what `useModalDialog` gives the dialogs.** `modalDialog.test.tsx`: the first focus, the focus back, Yes in the question, and the font's name with its text chosen.
12. **No test of the filter's options.** `searchFilter.test.tsx`: the options in Archi's order, what one changes, and the order of the specializations.
13. **A test looked after a fixed pause.** The test waits for the notice of the refusal.
14. **New Multiple… says that the model has no properties when their keys could not be read.** Not fixed here, see below.
15. **The library's status block is built twice.** Not fixed here, see below.
16. **`AGENTS.md` named one folder for every shared rule.** `AGENTS.md` and ADR-0020 say "a shared module".
17. **The comment of `useEditingRevision` was out of date.** The count has a context of its own, so the comment is right again, and the model tree and the text fields do not render for it.

The first commit summary said that the touch number field shows the old value until the read "in both shells alike", which held for the text fields only; it is corrected there, and its two limitations link to their issues.

## What a user sees

- Both shells: a swatch and a number field show what was chosen until the model is read again after the edit, and then what is stored. Before, some of them kept a value that was not stored: after a refusal, after someone else's change, or when another object was selected.
- Both shells: a number being typed and a colour being chosen are not replaced by a change that is read meanwhile. A number typed for one object and not applied is no longer carried to the next object selected: the classic shell applies it to the object that it was typed for, and the touch shell drops it, as its text fields do (#571; corrected by the second review of pull request #555).
- Both shells: a value chosen again before the model is read is no longer lost.
- Touch shell: the number field shows the new number until the read, where it showed the old one for that moment. Classic shell: the keys that were read before stay below the error, in the search.

## Archi

Nothing ported.

## Validation

- `pnpm check` passed after the last change to code, with `main` merged in: 5,910 unit tests passed and 2 skipped, and the 32 performance tests passed.
- `apps/web/test/appliedValue.test.tsx` asks each clause of the rule of both controls, against an app-api whose answers and reads the test holds back. `appearance.test.tsx` and `touchStyle.test.tsx` ask the same flows of each shell's own controls: refusals that read the view again and that read nothing, another object before the read, another user's change under a typed number and an open picker. `editing.test.tsx`, `queries.test.ts`, and `command-stack.test.ts` hold when the editing is at rest, the wait for the reads, and the count.
- Mutations: 38, each of which fails a test: the parts of the rest and of the rule one by one, the blur in each shell, the keys per component, the item of the Colours tab, the error and the keys of the search in each shell, the order and the presence of the filter's options, and what the dialogs focus.
- The smoke suite and the GUI suite were not run in this round; they run in the pull request's CI. So the order of the events of a real browser, such as a number typed back and left, is held by unit tests only.

## Findings not fixed

- New Multiple… and the property keys that could not be read: #562. The issue #305 names the search only.
- The library's status block, built twice: #563. #305 leaves it out of its scope.

## Known limitations and follow-up

- A text field (`model/draft.ts`) still shows the old value between an edit that was made and its read, in both shells alike, and keeps a text whose refusal reads nothing again, on purpose.
- The controls that are neither a swatch nor a number field, such as a list or a check box, are controlled by the stored value, so they show the old one until the read, in both shells alike.
