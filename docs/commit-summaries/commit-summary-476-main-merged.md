# Commit summary: main merged into the gesture after a new object (#476)

## Scope

This commit merges `main` into the branch of pull request #505 after pull requests #508 (#498), #504, and #509 were merged. #498 lets a drawn connection, a cut, and a paste take a place in the view's order when they are asked for (`placeInOrder()`, with `send` and `end`), and a refusal drops the places. This branch counts an own edit that adds objects from when it is asked for (a paste before its copy is read), makes the gestures that depend on every child of a container wait for the view's new objects (`whenNewShown`), and a refusal drops those gestures too. The merge keeps both behaviours.

## Conflicts and their resolution

- **`apps/web/src/views/clipboardEdits.ts`:** both branches changed the paste. #498 has it take a place in the order (`placeInOrder`); this branch had it count as an adding edit through its own `addingEdit()` handle, which ran the edit as `runEdit` does. The paste now takes its place with `placeInOrder({ adding: true })`. That place is counted as an own edit that adds objects from the moment the paste is asked for, and it sends its edit in its place as #498 has it. `addingEdit()` and its `AddingEdit` type are gone, as the paste was their only user.
- **`apps/web/src/views/viewEdits.ts`:**
  - `placeInOrder` takes the option `adding`. With it, the place begins an adding edit when it is made. The adding edit ends as dropped, so that it needs no read, when the place is given up (`end`), when a refusal drops the place, or when the view takes no change at `send`. When the place sends, its guard carries the adding edit, so the edit's end records its answer, as for any other adding edit.
  - `newGuard`, from #498, takes the adding edit too, and `guardedInOrder` passes its `adding` to it. That resolves the conflict over the guard that both branches built.
  - `runIn` existed only for `addingEdit`, so it is folded back into `runEdit`.
  - The comment of `dropWaiting` names both kinds of dropped gestures. A refusal aborts the places (#457, #498) and drops the gestures that wait for new objects (#476). The message counts each once: a place leaves the set of places when it sends, so its guard is counted among the preparations and not as a place too.
- **`docs/adr/0014-operations-api.md`** (merged by Git without a conflict, then corrected): the #476 bullet named "the gestures prepared outside the view's order" and called a paste that waits for its copy a case where an object asked for later is stored first. Since #498 a paste holds its place, so only a drop that reads relations is still such a case. The bullet now says so, names the places of #457 and #498, and says that each dropped gesture counts once. The #457/#498 bullet needs no change: what it says of cut and paste still holds.
- **`apps/web/test/views.test.tsx`:** the test "Order ▸ keeps a new object asked for after it at the end, also when an earlier paste is stored after it" depended on a note asked for after a waiting paste being stored before it. Since #498 that order cannot happen. The test now covers the order that does happen: the note waits behind the paste, and Order ▸ still places it at the end. A new test covers a refusal of an edit that comes before a paste waiting for its copy and an Order ▸ waiting for that paste: both are dropped, the notice counts 2, and an Order ▸ asked for afterwards is made at once because the dropped paste adds nothing. Two mutations make it fail: the place not ending its adding edit when a refusal drops it, and the waiting gestures not counted in `dropWaiting`. Without `adding: true` on the paste's place, four paste tests of #476 fail.

## Validation

- Targeted: `apps/web/test/views.test.tsx`, `arrangeShown.test.ts`, `touchMenus.test.tsx`, and `touchConnectDropped.test.tsx`: 159 of 159 passed. The web type check and ESLint pass on the changed files.
- The full check (`pnpm check`) passed after the resolution: 5773 tests passed and 2 skipped, and 32 of 32 in the scripts' suites.
- A fresh smoke stack: the integration smoke passed 169 of 169 steps, and the GUI specs `diagram-editing`, `clipboard`, `touch-shell-menus`, `connections`, and `touch-shell-connect` passed. The pull request's CI runs the whole GUI suite.
- HealthyData: `7befee5` (`origin/main`).

## Known limitations

#506, #507, #510, and #511, as before.
