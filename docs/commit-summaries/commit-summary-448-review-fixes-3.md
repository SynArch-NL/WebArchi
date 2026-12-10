# Commit summary: the third review fixes of the own edits shown at once (#448)

## Scope

The fix of a finding of the external review of the pull request of issue #448 (a view shows every own edit of its scene at once), of its commit 6dddc03f: one finding, P2, which holds.

## The finding

A bendpoint drag pressed while a reconnect waits for its dry run, or while a turn of relationships reads them, and released after the edit was handed over, was stored against the wrong ends. `show` named the connections that the edit moved as shown when no preparation waited behind it, but a gesture under way has no guard until it ends. The engine keeps the scene that such a gesture started on and drops the scene given meanwhile when the gesture reports a change (`Diagram.update`), so the bendpoints were built against the ends before the edit, and the client moved the drag's edit on over the reconnect or the turn instead of letting it meet the conflict.

## Changes

- `apps/web/src/views/viewEdits.ts`: the view notes whether a gesture that holds the engine's scene is under way (a drag, a resize, a bendpoint dragged, moves by the keys not reported yet), as the engine reports it through `onGesture`. `show` names no connections as shown while one is, as it names none while a preparation waits behind the edit; so a bendpoint dragged on them meets the edit as a conflict, after which the view is read again. `runShown` follows the same rule, although none of its callers names connections today.
- `docs/adr/0014-operations-api.md`: the bullet on gestures that are not moved on over an own change names a gesture under way when the change is shown.
- `apps/web/test/views.test.tsx`, the #448 group: a bendpoint drag pressed while a reconnect waits for its dry run and released after the reconnect was handed over, and one pressed while a turn reads its relationship and released after the turn was handed over, each meet the edit as a conflict with the version that they were built on.

The comparable places, checked: a move, a resize, and moves by the keys hold the scene too, but their edits store bounds, which do not depend on a connection's ends, so they are not moved on over anything that they were not built on; the rule covers them all the same. Of the edits that `runShown` shows, none moves a connection's ends. The other edits shown at once store absolute values (bounds, places, bendpoints, the router), so a gesture under way that comes after one of them stores what the screen shows when it ends.

## Validation

- The two new tests fail without the check of the gesture under way in `show` (no conflict notice: the drag's edit is stored) and pass with it; the views suite, 103 tests, passes.
- The tests wait for events (the answers of the app-api, the read asked for, the notice of the refusal), not for the clock.
- `pnpm check` after the last change: passed (unit suites 379 files, 5557 tests passed and 2 skipped; performance suite 7 files, 24 tests).
- Not run: the smoke suite; it runs in the pull request's CI. No stack test was run for this workset, so the HealthyData commit of the last stack test is 7befee5.

## Known limitations and follow-up

- A gesture that ends without a change, such as a press on an object, while such an edit is shown still keeps its connections from being named: a bendpoint dragged on them before the view is read again then meets the edit as a conflict, as one made while the edit waited does.
