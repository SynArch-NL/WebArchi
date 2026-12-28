# Commit summary: the second review's fixes of what is typed in a field (#571)

The second own review of the pull request for #571, of the fixes of the first one. A check of each finding followed. Six findings were left, three P2 and three P3, and none was refuted. Two more are other work, #623.

## Scope

The rule stands: an edit is made only as the user goes to something else. Some moves and selections of the app itself still counted as the user's. They no longer do.

## Main changes

- **A move that the app makes by itself is no place that changed** (`navigate` and `useRoute`, `apps/web/src/routing.ts`): from a view that is gone, to a view's new ID, or from a model that may no longer be read. It replaces two special cases of the first round, in `TouchView.tsx` and `OpenModel.tsx`.
- **A selection that the app makes by itself is `kept`**, in both shells: an object with its new ID, a new object as it shows, and a copy. So is what the touch shell's sheet over the page shows by itself.
- **An edit is sent only in the session in which the user made it** (`sessionNow`, `apps/web/src/session/session.ts`). The one place that sends the edits asks for it (`EditingContext.tsx`), so it holds for every edit that first reads what it needs or waits for its turn (ADR-0016).

## The findings

1. **A view that was gone stored half a word of the sheet over it.** The typing goes on, with its text and its focus, also when the view gets a new ID. Back gives it up then. A view that opens after the user created it still leaves the field. The picker of the views waits until the sheet has closed.
2. **A property value typed for several objects was refused as a whole when one was gone.** The objects that the panel still reads get it, at Enter and as the user goes.
3. **No test held that a click in the tree is the user's again after the linked tree followed the view.** `leavingWorkbench.test.tsx` has a test for each of the five changes that passed.
4. **An object's new ID counted as another selection.** The fields of the other objects now stay, with what is typed in them.
5. **Half a word was stored when a new object was selected as it showed.** Nothing is sent. The text is lost with the user's own selection, until #602 keeps that.
6. **The end of the GUI flow passed also when the removed number field sent an edit.** The flow now makes an edit after it, which is answered later than any that was sent before, and counts what the page sent.

## Not fixed

None. The limits:

- What is typed ends without an edit when someone else deletes something that it is not for (#623).
- What is typed for the one object that gets a new ID goes with its fields, without an edit, as before.
- A new element of the model tree is named in place as its row shows. That takes the focus, so what is typed in the Properties applies, as before.

## Tests

- `leaving.test.tsx`: the findings in the touch shell, with `popstate` before `hashchange` as in a browser, the property value, and the rule for the session.
- `leavingWorkbench.test.tsx`: the findings in the whole classic shell. `repairId.tsx` gives an object a new ID in both.
- Mutations: 38 one-line changes to the code of this round, each of which fails a test. Among them the five of finding 3.

## Validation

- `pnpm check` passed on the final code: 7,523 unit tests passed and 2 skipped, and the 32 performance tests passed.
- On a fresh smoke stack with Trilibre `main` at `337f3a1`: `pnpm smoke:integration` passed its 174 steps, and the 23 tests of the GUI specs `formatting` and `touch-shell-style` passed, the flow of finding 6 among them.
- In Chromium, with the app against the fixtures of the unit tests: finding 1 as the review did it, with back after it; the rule for the session, at a sign-out and for another user in another tab; and the 30 combinations of the first summary again. With the defect of finding 6 put back, the end of the flow passed in five of five runs as it was, and failed in five of five as it is.
- Not run: the rest of the GUI suite, which the pull request's CI runs, and any browser but Chromium (WebKit waits for #206).
