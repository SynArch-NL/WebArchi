# Commit summary: the review fixes of the own edits shown at once (#448)

## Scope

The fixes of the review of the pull request of issue #448 (a view shows every own edit of its scene at once). The review of its first two commits left 14 findings after the refutation: one P1, six P2, and seven P3. All are handled in this workset; one stays in part, with its reason below.

## Changes

### What the view stores beside the scene (P1)

- `apps/web/src/views/viewEdits.ts`: the view keeps what its own edits that the scene shows stored and the scene does not carry (`OwnStored`): the size of each object that such an edit gave bounds (-1 for a default) and the view's router. `storedBy` derives it from the operation of a shown edit and of a drag; it goes back with the scene when an edit is refused, and a new read of the view clears it. `storedSizeOf` and `storedRouter` answer it, falling back on the view as read.
- Every path that kept a default size (-1) from the view as read now asks `storedSizeOf`: the drag (`applyEdit`), `setBoundsOf` of Align, Match, Default Size, and Reset Image Aspect Ratio, Delete from View (keep children), and the loop of a connection from an object to itself (a new connection and a reconnect). Before, a gesture right after a shown Match Size or Reset Image Aspect Ratio of an object stored at -1 sent -1 again and undid it; a drag right after a resize of such an object did the same.
- `arrangeEdits` and `useConnectionEdits` no longer take the view as read (`view`, `state().view`) for this.

### The scene to go back to (correctness-2, security-tests-3)

- The edits that the engine shows and that wait for their turn are kept in the view's order (`waitingShown`), drags included. An edit prepared in turn and shown when it is handed over (a reconnect, a turn) goes back on a refusal to the scene before the first of them, which are dropped with it, and gives each of them its own change in the scene that they go back to. Before, a refused reconnect left an Align shown behind it on the screen until the read.
- `show` of `ViewEdits` takes a function of the scene instead of a scene, for that.

### A turn right after an own turn or reconnect (correctness-3)

- `invertConnections` takes its place in the view's order at once, as a reconnect does, and reads the relationships after the edits handed over before it are answered (`edits.answered()`). Before, it read them at once, met the user's own turn or reconnect that was not stored yet as a conflict, and lost the second turn. A gesture made while the turn reads now waits for it, as it does for a reconnect.

### The Connection Router (correctness-4)

- Connection Router ▸ compares the choice with the router as stored after the own edits (`storedRouter`), so Manual right after a shown Manhattan is sent; the touch shell marks the router from it too. The classic menu marks it from the scene already.
- Stays in part: the router field of the Properties and of the touch details still shows its change after the read, as the other properties do. It changes the view's version only, which no gesture expects; ADR-0014 now says the Connection Router of the view's menu is shown at once, and lists the Properties' router among what is shown after the read.

### Delete from Model in a view (docs-rules-1)

- `deleteFromModel` of `viewEdits.ts` runs the confirmed delete in the view's order with the scene without the components of this view that its dry run names (`impact.components`), with what is nested in or attached to them, so a gesture right after it is not built on them; a refusal goes back. It runs with the view's edits as they are when the user confirms it.

### Tests (security-tests-1, -2, -3, -4)

`apps/web/test/views.test.tsx`, the #448 group:

- `versionedRoute` keeps the status of each answer (`answers`), and `allMade` decides that no edit met a conflict from those statuses once all are answered, instead of a wait of 50 ms (#462). It knows the view's own version, can refuse an edit (`refuse`), and gives a delete's dry run an impact.
- New: Match Size of an object stored at -1 and then a drag of it; Match Size of a child stored at -1 and then Delete from View (keep children) of its group; Cut shown at once; Delete from Model shown at once; Connection Router ▸ Manhattan shown at once and Manual right after it sent; an Align that waits behind a refused rename goes back when it is dropped; a refused reconnect goes back to the scene before an Align shown while it waited for its dry run; a turn right after an own turn of the same relationship.
- Mutations, each failing its test: `storedSizeOf` reading only the view as read (both Match Size tests); Cut handing over the unchanged scene; the router edit handing over the unchanged scene; `storedRouter` reading only the view as read; the dropped edit's going back in `runShown` switched off; the prepared edit going back to the scene at hand-over; Delete from Model handing over the unchanged scene; the turn reading without waiting for `answered()` (its test lets the first answer wait one task, so that such a read would come first; what passes does not depend on it).
- `apps/web/test/arrangeShown.test.ts` gives the edits' `storedSizeOf` and `storedRouter`.

### Documents (docs-rules-2 to -6)

- `docs/adr/0014-operations-api.md`: Delete from Model run in the view and the menu's Connection Router among the edits shown at once; what is kept beside the scene; going back before the shown edits that wait behind a refused one; the view that made a reconnect or a turn keeps `drawing` too when a gesture was made while it waited; the turn's place in the view's order; the new objects with issue #476; and that the scene follows the app-api's `buildReconnect` and `buildComponentEdits`, so a change of their rules changes `ownScene.ts` in the same change (docs-rules-5; `ownScene.ts` says it in its header).
- `packages/editing/test/own-versions.test.ts`: the two older comments say that they test an edit recorded without `shown`.
- The validation of the first commit, which its summary left to the pull request, is recorded below (docs-rules-6).

## Validation

- First commit of the pull request (5c663ab9): `pnpm check` passed; the smoke suite on a fresh smoke stack with HealthyData `main` at 7befee5 passed 169 of 169 steps, and the GUI specs of connections, diagram editing, acceptance, clipboard, and the touch shell's menus passed (36 and 1).
- This workset: `pnpm exec vitest run` of the whole of `apps/web` (78 files, 856 tests) passed; `tsc -b` of `apps/web`, ESLint and Prettier of the changed files: clean. `pnpm check` after the last change: passed (unit suites 379 files, 5550 tests passed and 2 skipped; performance suite 7 files, 24 tests).
- Not run: the smoke suite; it runs in the pull request's CI. No stack test was run for this workset, so the HealthyData commit of the last stack test is 7befee5.

## Known limitations and follow-up

- New objects (a create, a paste, objects added from the model tree, Generate View) still appear only after the view's read: an Order ▸ or a Delete from View (keep children) of their container in that window does not see them. Issue #476.
- The router field of the Properties and of the touch details shows its change after the read (above).
- A gesture made while a reconnect or a turn waits for its dry run, read, or question is built on the scene before it and still meets it as a conflict, after which the view is read again.
