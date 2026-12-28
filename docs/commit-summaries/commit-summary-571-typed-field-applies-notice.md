# Commit summary: a notice says what was typed and dropped (#571)

The owner decided the two open choices of #571 on 2026-12-28. Escape in a field of the touch shell stays as it was built (2A). What is typed and not entered still applies only as the user goes to something else; new is that a field that goes for another reason **says so in a short notice** (1B).

## Scope

The notice, in both shells, and what it takes. When an edit is made has not changed.

## What the user reads

- **Someone else deleted the object, its property row, or its view; a read failed; or the app itself moved,** as to a new object that it selects: `What you had not entered yet was dropped: Name "Half a na".` So too when only the app-api finds that the object is gone, in place of silence, while the model is open.
- **The user may only read from then on:** the same notice. The touch shell takes the fields of the view's own sheet away at once. The classic panel disables its fields with the text in them, and the notice comes when the user goes to something else. It replaces "You may read this model, not change it." there, which an entered edit still gets. So does a text field of a touch sheet over the page: it stays, read-only with its text, and the press that closes the sheet leaves the field first, which enters the text.
- **The user lost the model:** the library says it after its own sentence, as the notices go with the open model.
- **The text goes as the model closes,** at a press on the library or another model: that screen says it.
- **A view that is gone in the touch shell** has its own notice as before, so two show.
- **No notice** after a move of the user, Escape, or back; for an unchanged or invalid value; for a text that a refusal gave back, which has its notice; for a screen that failed, which says itself that a text is lost (#328); and once the session ended or is another user's.

## Main changes

- `apps/web/src/model/leaving.ts`: a field tells what it holds (`held`) with its label. The one place that knew that no place changed now hands that to the notice.
- `apps/web/src/editing/droppedTyping.ts` is new: one notice for all that goes in one change of the screen, each text on one line and cut after 80 characters. As a model closes, its editing leaves what the user was not told of, once, to the screen that comes next.
- `useDraft`, `useNumberField`, and `useColourPicker` take the label of their field.
- The cell of the classic Properties tab leaves by a component of its own (`LeaveCell`), so that it goes with its row. A value that differs between several objects shows as an empty cell. Untouched, it is no typing, and a press on another object leaves it alone.
- The classic number and colour fields do not hear the change that Chromium reports of a field that it disables. Nobody entered it.
- `useLeftModel` (`apps/web/src/model/lostAccess.ts`) is the message of both libraries.

## Choices

- **The notice names the field and quotes the text,** not the object, which the shared fields do not know. The user has just seen it.
- **For several objects of which only the app-api finds that one is gone,** the message of the refused edit stays: it says that no object got it.

## Tests

- `leaving.test.tsx` and `leavingWorkbench.test.tsx`: the notice per reason in both shells, one for two fields that go at once, a long text, none after a move of the user, Escape, or back, none under Strict Mode by itself, and the library with and without it. Two sessions: the next user reads nothing of it.
- `formatting.spec.ts`: the flow in which another client deletes the figure expects the notice.
- Mutations: 37 one-line changes to the code of this round, each of which fails a test. Among them: no notice, one at a move of the user too, one per field, one of a text that was entered or cancelled, one that the next user reads, and each library without it.

## Validation

- `pnpm check` passed on the final code: 7,753 unit tests passed and 2 skipped, and the 32 performance tests passed.
- On a fresh smoke stack with Trilibre `main` at `337f3a1`: `pnpm smoke:integration` passed its 174 steps. Of the GUI specs `formatting`, `touch-shell-style`, and `properties`, 24 tests passed and one failed, the flow above. The page showed the notice, but the flow's locator also matched the live region of the workbench's layout. It names the region "Messages" now.
- With that, and `main` merged in (`ec8ea895`), on another fresh smoke stack with the same Trilibre: the 174 steps passed, and so did the 23 tests of `formatting` and `touch-shell-style`, the flow with the notice among them.
- In Chromium, with the app against the fixtures of the unit tests: a name, an opacity, and a colour of an open picker, in both shells, with five ways to go. Each of the 12 presses of the user sends one edit and shows no notice; the 18 others send nothing and show the text once.
- Not run: the rest of the GUI suite, which the pull request's CI runs, and any browser but Chromium (WebKit waits for #206).

## Known limitations and follow-up

- What is typed still goes when a new object is selected as it shows (#602), when a panel's later read fails (#596), and when someone else deletes something that it is not for (#623). Each now shows the notice.
