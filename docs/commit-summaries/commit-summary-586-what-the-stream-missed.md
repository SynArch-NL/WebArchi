# Commit summary: a tab reads what its event stream missed, also when it read the model in between (#586)

Closes #586.

## Scope

A tab learns from the `hello` of its event stream that it missed changes: the last change there is another one than the tab has. But the tab gets the model's last change in other ways too, without what the changes before it left. The `hello` then found no difference, and the tab went on showing the old state without a sign of it. Now the `hello` is compared with the last change that the tab knows, which is one of which it has read, or reads again, what it and every change before it changed.

The ways in which the last change came alone:

- from the issue: the read of the model at a refusal of the stream; its read on a return to the window; the answer of an own edit made while the stream was away;
- found beside those: any other read of the model, as by a panel or by an edit of the model itself; the answer of an own edit that was under way as the stream broke; a model that is closed and opened again after its stream was away; and an own edit answered while the stream held a change of someone else back during a check of the user's access, which it drops when that check fails.

Looked at, and no way: a dry run, whose answer brings no last change; an import, which is an own edit; and the library's list of models, whose last changes nothing is compared with.

## Main changes

- **`apps/web/src/editing/knownChange.ts`** (new) holds the rule in one place: what makes a change known, and when changes may have been missed. The last change known goes with the read of the model in the query client, so it stays while the model is closed, for as long as what was read of the model does.
- **`apps/web/src/editing/EditingContext.tsx`** asks it at a `hello`, at the first answer about the model as it opens, and at the first answer after a read that failed (#580). It tells it of the changes that the stream tells and of the answers of the own edits, with the stream that each edit named. The comparisons that stood there, one for each of these, are gone.
- What was missed counts for the gestures that depend on every child of a container from the `hello` on, as before (#506).
- ADR-0019 says what a `hello` is compared with, and ADR-0014 has one limitation less.

Both shells have it, as the open model around them holds the editing and the stream.

## Choices

- **After an own edit made while the stream was away, everything is read again once at the next `hello`,** also when nothing was missed, as nothing tells whether a change of someone else came before it. Not chosen: the change before it in the answer of an operation, which adds to the contract of the operations route what spares one read after a lost connection.
- **An own edit made while the stream is open is known, also while the model's read fails.** Issue #607 had everything read again after each own edit then, as the stream might have been away; that is now what counts. Not chosen: that condition beside the new one.
- **The next `hello` finds what was missed, and not each read of the model while the stream is away.** That shows it up to a minute earlier, but has everything read again after each own edit made in that time.

No Archi source was ported. Deviation from Archi: none; Archi has one user per model.

## Tests

- `knownChange.test.ts` (new): the rule by itself.
- `missedChanges.test.tsx` (new), in the workbench over the view as stored: for each way above, a note and a renamed folder of someone else show at the next `hello`, and the `hello` after that reads nothing but the access; Delete from View (keep children) right after the `hello` keeps the note that the view does not show yet; and a stream that missed nothing has only the access read again, also after an own edit, its Undo, and a change that it told. On the code of `main`, 12 of its 18 tests fail; the other six hold what stays.
- `answeredAgain.test.tsx`: the tests of #607 with an own edit say whether the stream was away, with a case for each. The one in which the stream told of a later change after such an edit has the `hello` between the two, as a stream that opens again has. In the test of a last change that is the one from before, the stream tells of that change first, as only a read brought it.

Each of these changes to the code makes at least one test fail: a read of the model that makes its last change known, or that is compared each time; an own edit that always counts, never counts, or counts under another stream; a change of the stream that does not count; the access that takes nothing back; a last change known that ends with the workbench; the objects of a container not counted; an answer that replaces what an open stream told; and no comparison after a read that failed.

## Validation

- `pnpm check` passes: 8,871 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite on a fresh smoke stack with Trilibre `main` at `fd524bf`: 174 of 174 steps, and the two GUI flows of `live-updates.spec.ts`.
- Not run: the rest of the GUI suite, which the pull request's CI runs, and the comparison with Archi's images, as nothing is drawn in another way. No GUI flow breaks a stream on purpose: the ways above are held by the component tests, whose stream is a fake one.

## Known limitations and follow-up

- While the model opens, its first answer counts for what is read beside it. A change stored in the moment between those reads, and before the stream listens, is not found ([#656](https://github.com/SynArch-NL/WebArchi/issues/656)).
- The description of the event stream in the app-api's OpenAPI document tells another client to compare the `hello` with the last change that it read. That is unchanged here.
