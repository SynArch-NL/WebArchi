# Commit summary: the touch shell creates what is asked for while the model is still being read (#598)

Closes #598.

## Scope

A new view and a new element go into a top-level folder of the model, whose ID the web knows once the folders are read. Asked for before that, the touch shell refused: "the model is still being read. Try again." The pickers of a new element had closed by then, and the name typed was gone. The New View sheet stayed open, with the message in the page under it, which the sheet covers on a phone. The shell now waits for the read under way.

## Main changes

- **The wait** (`apps/web/src/touch/createWhenRead.ts`): `useCreateWhenRead` creates at once when the folders are read, as before. Otherwise it keeps what was asked for, waits for the read under way with `readQuery`, and creates in the render that has the folders. A read that fails gives its message.
- **New View** (`NewView.tsx`): the sheet stays open while it waits and says so, with its fields read-only, so that what was asked for is what is made. Its fields are a component of their own now, for the limit on the length of a function.
- **The picker of a new element** (`AddPicker.tsx`), in its three uses: `New Element` in the bar, `Add…` in a view, and `⊕`. It stays open while it waits and names what it is about to create.
- **The texts** (`packages/texts/src/en.ts`): `notCreated` of a view and of an element says that the folders could not be read, and why. A model that has no folder for the view or the element has a text of its own, where it also got "still being read".

No Archi source was ported.

## Choices

- **The sheet or picker stays open until the creation is sent.** Closed as done at once, a failure would have to bring the name back, and the new view would open after the user had gone on to something else.
- **What the user does while it waits:**
  - A second tap on Create makes no second view. Another type chosen in the picker takes the place of the first.
  - Closing the sheet or picker, by its buttons, Escape, a tap outside, or back, gives the creation up. So does leaving the view that a picker adds to, leaving the model, a switch to the classic shell, and the end of the session: nothing is created behind the user's back.
  - An Undo by the keys takes back the edit before it, with the New View sheet, `New Element`, and `Add…`. The creation is no edit until the folders come, and is asked for after the Undo.
  - `⊕` holds its place in the view's order while its picker is open, as before. So an Undo waits for it, and takes back the new element with its relationship; the edit before it stays.
- **The next request after a failure** reads the folders again.

The decision is a row in `docs/adr/README.md`.

## The comparable places

- **Every other create of the touch shell** needs no folder that is still to be read: `New` in the folder view uses the folder that it shows; Duplicate, Generate View For…, and Paste leave the folders to the app-api; a note, a group, a legend, an element of the model, and a view reference go into the view only. `Connect…` and `⊕` show once the relationship rules are read. There is no view from a template: templates are models.
- **The classic shell's New ▸ in the model tree** acts on a row of the tree, whose folder is read by then: it neither waits nor refuses, and asks for no name before it creates. The classic shell has no `Ctrl`+`N`.
- **The classic shell's palette, Quick Add, and Magic Connector** need the top-level folder of a new element too. Before it is read they make nothing and say nothing. Nothing is typed at that point; the palette's tool stays in hand. They are outside this issue and stay as they are.

## Tests

- `apps/web/test/touchCreateWhileRead.test.tsx`, new: for New View and each use of the picker, the read of the folders held and then answered (one creation, with the name typed, after two taps), and held and then failed (the text, the name kept, and the creation at the next request). Also: closed or left before the folders come, another type chosen meanwhile, an Undo meanwhile, a note, which waits for nothing, and a model without the folder.
- `apps/web/test/touchEdits.test.tsx`: the test of the old refusal is gone; the new file holds what it checked of the types used last.
- `tests/gui/specs/touch-shell-views.spec.ts`: the flow of New View holds the read of the folders back until after two taps on Create, and finds one view.

## Validation

- The new component tests on the code before the change: 18 of the 19 that there were then failed, all but the one of the note. With the change all 23 pass. Of three mutations of the hook, one that creates after the sheet closed fails 1 test, one that ignores the failure of the read fails 4, and one that refuses while the folders are read fails 18.
- `pnpm check`: 429 test files, 7,347 tests passed and 2 skipped, and the 32 performance tests.
- On a fresh smoke stack with Trilibre `main` at `f1d63cd`: `pnpm smoke:integration`, 174 of 174 steps, and the GUI specs `touch-shell-views`, `touch-shell-model`, `touch-shell-connect`, `touch-shell-edits`, and `touch-shell-picker`, 33 passed, 3 skipped, and 3 failed. The 3 were the changed flow in its three projects, on its own new check of the number of views, which read the wrong field of the answer. Corrected, `touch-shell-views` passes on a second fresh stack at the same commit, 6 of 6; `pnpm check` ran before that correction, after which the spec was linted and type checked alone.
- Not run: the changed GUI flow on the code before the change, the rest of the GUI suite, which CI runs, and the comparison with Archi's images, as nothing that a view draws changed.

## Known limitations and follow-up

- A creation that the app-api refuses after the sheet closed still loses the name typed, as before.
