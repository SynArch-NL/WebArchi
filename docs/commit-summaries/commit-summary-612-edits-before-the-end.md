# Commit summary: the edits that wait are stored before a sign-out ends the session (#612)

Closes #612.

## Scope

A sign-out asked for the end of the session at once and waited only for the calls that were under way (#580). An edit that waited for another one was sent after the end and refused, and one that still read what it needed was not sent any more (#571). Nothing told the user, as the screens were gone.

Now the edits that wait go out first, and the session ends after them, here and everywhere. The wait has a limit of fifteen seconds, after which the end is asked for whatever is not over. When an edit was not stored after all, or got no answer, the sign-in screen says that the last changes may not all be stored.

Not in this change: an edit whose own answer is lost, which the page cannot settle; it is told as one that may not be stored.

## Main changes

- **What a sign-out waits for is in one place** (`changesUnderWay.ts`, for the whole page): beside the calls that change something, the edits that are not over. It is fed where the edits are counted already, and holds nothing of its own about them:
  - `ModelEdits.began`, for every edit from when it is asked for or handed over, and every Undo and Redo;
  - `askedIn` of `EditingContext.tsx`, for one that waits in the order of its view, and an Undo or a Redo behind it;
  - the reads and the dry runs of `operations.ts`, as an edit is asked for only once what it needs first is answered.
- **`editsOver`** looks again a task after the last one ended, so that the edit that was read for and an Undo behind the last edit are seen.
- **The first try to sign out waits for it** (`askForTheEnd` of `session.ts`), for as long as a try gets. The later tries do not, so a sign-out that fails is asked for again as before. The page says meanwhile what it said while a call was under way: "A change of yours is still being stored."
- **The sign-in screen tells** (`editMayBeLost`, `LoginScreen.tsx`): an edit that fails, is refused, is dropped, or whose question goes unanswered once nobody is signed in on the page. The text does not say what it was, as the next user may read it, and it goes when somebody signs in.
- The sign-in screen and the page of the sign-out are the same in both shells, so nothing differs between them.
- ADR-0016 has the rule in "A sign-out holds once the app-api has answered it", ADR-0014 refers to it, and `docs/testing.md` has the new flow.

No Archi source was ported: Archi has no session, and its commands change the model at once.

## Tests

- `signOutEdits.test.tsx` (new, 30 tests), on a view with an app-api that refuses what comes after the end:
  - by either sign-out: an edit behind another in the command stack, a drop that reads its relationships with a drag behind it, an edit whose dry run has no answer yet, an Undo behind its edit, and an Undo that waits in the view are stored, and the end comes once, after them;
  - with no edit the end is asked for at once; an edit without an answer, and a read without one, hold it for fifteen seconds; a sign-out that fails is asked for again without another wait; another tab that signs out first ends the wait, and nothing more is sent;
  - the sign-in screen tells of a connection that was being drawn, an edit that is refused or gets no answer, an Undo that gets none, and a dry run or a first read that fails; not of one that a screen told of before, not after somebody signed in, and not to another user; a nesting is stored as with None.
- `changesUnderWay.test.ts` (new, 4 tests): the wait holds until every edit is over, those asked for meanwhile and the one that a read was for among them, and a read that fails ends it too.
- `signOut.test.tsx`: "after edits that wait for one another" has an app-api that refuses an edit once the session has ended, as the issue asks. What it held before, that the end is asked for until no call is under way, has a test of its own.
- `leaving.test.tsx`: what is typed for several objects is stored before the end when the user signs out, also when it still reads the names or waits for its turn, and is not sent when the session ends by itself.
- `heldTimers.ts` (new) holds the waits of a length for a test, taken out of `signOut.test.tsx`.
- `session.spec.ts` of the GUI suite: a sign-out with a rename behind a documentation whose answer is held, and both there after the next sign-in.

Each of these changes makes at least one test fail:

- a sign-out that does not wait for the edits, that waits without a limit, or that waits again at every try;
- an edit or an Undo that does not count, one that waits in the order of its view, each of the three reads of `operations.ts`, or a dry run; and a wait that does not look again a task after the last edit;
- a sign-in screen that is not told by an edit, by an Undo, by what an edit needs first, or by a question left open, that is told by every edit of a view, or by one that fails while the user is signed in; and a message that never shows, or that stays after a sign-in.

## Validation

- `pnpm check` passes: 8,946 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite and the GUI flows of the session, with the account in the touch shell: their result, with the commit of Trilibre, is in the pull request, as they ran after this commit.
- Not run: the rest of the GUI suite, which the pull request's CI runs.

## Known limitations and follow-up

- A page that is closed, or loaded again, while it waits leaves the session, as it did before the answer to a sign-out. The page says that the sign-in screen shows once the change is stored.
- The tab in which the user signs out knows nothing of the edits of the other tabs. Those that wait there are not sent, and the sign-in screen of that tab tells of them.
- A delete that the user has not confirmed when they sign out is no edit yet: nothing tells of it.
- An edit that got no answer may be stored: the text says "may not".
