# Commit summary: the review fixes of the notice of a dropped text (#571)

The own review of the notice that says what was typed and dropped, in the pull request for #571. A check of each finding followed. All five findings were left, two P2 and three P3, and none was refuted. All five are fixed.

## Scope

What the user reads of a text that goes with its model, and one property cell. When an edit is made has not changed, but for that cell (finding 4).

## The findings

1. **A text that went as its model closed was dropped without a word (P2),** as when a user who may only read by now goes on to the library. The screen that comes next now tells it: the library of either shell, or the editing of the next model.
2. **No test typed in a name cell of the classic Properties tab, or dropped a default colour (P2).** Tests only: the name and the value cell, also typed back to what it held, and a default colour, in both shells; and the name of a property in the touch shell.
3. **The library could tell a text of another model, or one whose notice was long gone (P3).** It is one fault with finding 1: what the library told belonged to the page, and to no model or notice. See "Main changes".
4. **A value of several objects that the user emptied was neither applied nor told of (P3).** The cell keeps whether the user changed it. At a press on another object an untouched one sends nothing, and an emptied one applies as at Enter.
5. **The test of a touch sheet over the page expected a notice that no browser gives (P3).** The behaviour stays: the press that closes the sheet leaves the field first, which enters the text, and the user reads that they may only read the model. The test leaves the field first too, and expects that message.

## Main changes

- `apps/web/src/editing/droppedTyping.ts`: as the editing of a model closes, it leaves two things with the ID of its model: the texts that no notice told, and those whose notice still showed. The next screen takes them once (`takeDropped`). It tells the first, and the second only when the access to that model was lost. The next model does not count them as its own.
- A notice holds the texts that it tells (`EditingContext.tsx`). One that the user put away, or that newer ones pushed out, is not told again.
- `useLeftModel` (`apps/web/src/model/lostAccess.ts`) is the whole message of both libraries, in place of `useLostAccess`.
- The screen that takes the place of a failed one takes the texts too, as it says itself that a text is lost (`ErrorBoundary.tsx`).
- `apps/web/test/render.tsx`: a test starts without what a field held as the test before ended.
- The summary of the notice is corrected: the text that goes with its model, the text field of a touch sheet over the page, and its validation on the merged head.

## Tests

- `leaving.test.tsx`: a text that goes with its model, told in the library, in another model, and in the library after the users' screen, once each, in both shells. A model that is lost while a notice shows, was put away, gave way to newer ones, or was of an earlier visit; and beside a second text. A session that ends in two ways, and a screen that failed.
- Mutations: 22 one-line changes to the code of this round and to the labels of finding 2, each of which fails a test.

## Validation

- `pnpm check` passed on the final code: 7,782 unit tests passed and 2 skipped, and the 32 performance tests passed.
- In Chromium, with the app against the fixtures of the unit tests: a name and an opacity that a user who may only read by now leaves by "All models" are each told once in the library, and nothing is sent. A name in the model's own touch sheet, closed by its button and by a press beside it, gives the read-only message.
- Not run: the smoke suite and the GUI suite, which run in the pull request's CI. Both last passed on the head before this round, with Trilibre `main` at `337f3a1` (the summary of the notice).

## Known limitations and follow-up

- **A refusal that comes after its model closed is told nowhere,** as of every edit (#415). So it is when the user leaves a model with a text for an object that someone else deleted, and only the app-api finds that out. No later screen tells it either.
- Enter, Tab, and a press elsewhere in the panel still store an empty value for several objects from a cell that nobody touched, as before this pull request.
