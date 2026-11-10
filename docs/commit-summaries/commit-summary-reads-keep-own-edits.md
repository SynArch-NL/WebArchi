# Commit summary: a read of a view never undoes the user's own edits

## Scope

Issue #69, phase B of the performance plan, on the branch `fix/69-reads-keep-own-edits` from `main` at `82e4045`. The defect of the plan's section 3.1: a read of the view that began before a later edit was stored took that edit off the screen, so that an object jumped back and forth during quick drags, a drag that started from the old place was lost, and a drag could take hold of the wrong object. Worksets B1 to B4, with decision 10 (the edits that wait behind a refused edit are dropped) and the review's finding on a view that the edit itself deleted.

## Changes

- **`packages/editing/src/view-reads.ts`** (B1): `ViewReads`, the rule as a small state machine for any shell: an edit of the view is under way from the end of its gesture, or the action that asked for it, until its answer; a read is shown only when no edit is under way and it began after the last answer, and is dropped otherwise, as a newer one follows; a read dropped without a newer one to come asks for one (`needsRead`). An edit ends stored, unchanged, refused, dropped, or with an outcome that is not known, after which the view is blocked until a read from after that moment is shown, and a failed read is asked for again, except a `404`, which ends it (the view is gone). `outcomeOf` tells a refusal from an outcome that is not known by `REFUSAL_CODES`: every code of the operations contract but `StorageUnavailable`, and what the app-api answers before an operation runs; what is not on the list counts as not known. Unit tests of the orders of the plan's section 4.3 (`view-reads.test.ts`), and `apps/app-api/test/refusal-codes.test.ts` holds the list to the route's codes (the app-api's tests now depend on `@webarchi/editing`; the client reads the page's origin without the DOM's types for that).
- **`packages/editing/src/command-stack.ts`:** an edit may name a group; `drop(group)` takes the edits of the group that still wait out of the queue, each rejecting with `DroppedEdit` instead of reaching the app-api; the executor gets the group, so that it drops before the next edit starts. Tests in `command-stack.test.ts`.
- **`apps/web/src/editing/EditingContext.tsx`:** `run` takes the group; when an edit of a group fails, the group's waiting edits are dropped in the executor and the owner takes the count (`takeDropped`); an edit whose outcome is not known reads everything again, as a conflict does; the notices for an outcome that is not known and for a dropped edit (`packages/texts`).
- **`apps/web/src/api/queries.ts`:** the time at which the latest read of a view began (`viewReadStartOf`), by the view, so that an answer equal to the one before is seen too.
- **`apps/web/src/workbench/views/ViewEditor.tsx`:** every edit of the view runs under its guard (`guardedInOrder`, `send`, `runEdit`): the gesture's edit from the moment the engine reports it, through ARM's reads and its dialog, the queue, and the write. A refused edit drops what waits behind it (the preparations not handed over and the edits in the queue), ends a gesture under way, puts the engine back to the scene the refused gesture started from, reads the view again, and says in one message how many later edits were not made. An edit whose outcome is not known drops the waiting edits too, freezes the engine, and lets the fresh read lift the freeze; a read that fails meanwhile is asked for again after a second, and a `404` closes the view's tab. The scene effect decides by `ViewReads` and runs on every completed read, also one whose answer equals the one before. A view opened for a concept selects it once per request, not at every read (B3). The label editor does not start while the view takes no change.
- **`packages/diagram/src/dom.ts`:** `setFrozen`: no gesture that changes the scene and no move by the keys; a press still selects; freezing ends a gesture under way. Tests in `dom.test.ts`.
- **B2, the comparable paths:** a resize, a bendpoint drag, and moves by the keys go through the same guard, as they end through the same `onChange`. A text under edit keeps what was typed when a read arrives: the properties' `TextField` takes a new value only while nothing is typed, the tree's rename and the view's label editor hold their text apart from the read; checked by a flow, no change needed.
- **`tests/gui/specs/quick-edits.spec.ts`:** the flows of #67 without their `test.fail` marks, the refused flow extended with a drag that waits behind the refused one and is dropped with its message, and a flow of the three texts under edit; `Holds` can refuse a held write when it releases it.
- **Documents:** ADR-0008 records the extended decision of 2026-11-06 and decision 10 (B4); the development agreements §7 the rule; `docs/testing.md` the flows.

## Archi sources

None. Archi's editor works on the model in memory and has no read after an edit; nothing is ported. Archi's command stack keeps one undo per move, which stays (decision 6 of the plan).

## Validation

On the `webarchi-smoke` stack, rebuilt from clean in one stack session and taken down afterwards, with HealthyData `main` `5cd8efb` (`pnpm healthydata:check`), and the stack's web and app-api built from this branch:

- `pnpm measure:drag`, without and with `MEASURE_DELAY_MS=200`: no jump and the right end in S2 at 80, 250, and 600 ms and in S3, where the analysis saw three jumps and a lost drag at 80 ms, and five jumps with the wrong end with the delay. One drag (S1): the write 129 ms, 7 reads after it, the view shown again 258 ms after the release (677 ms with the delay); the view of 500 objects: shown again 625 ms after the release (1,041 ms with the delay).
- `tests/gui/specs/quick-edits.spec.ts`: the six flows pass, without the marks of #67.
- `pnpm smoke:integration`: 138 of 138 steps. `pnpm test:gui`: 117 of 118 passed; the one failure was the refused flow in its form of that moment, which refused a write that the app-api had stored, so that the read rightly showed it; the flow now refuses before the write reaches the app-api, and the six flows passed by themselves on the same stack afterwards.
- `pnpm test`: 2,723 tests in 239 files, among them the new `view-reads.test.ts`, the stack's `drop`, the engine's frozen state, the refusal list against the route's codes, and the web's views with a refused move that drops the move behind it. `pnpm test:performance`: 10.
- `pnpm generate:check`, `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm depcruise` pass.

The preview is rolled out from this branch after the review (B29), as the change touches the web.

## Limitations and follow-up

- The guard flows of the plan's A2 beyond #67 (a read during ARM's dialog, an outcome that is not known with the relations after an ARM move, a drag while the read after it is held or fails) are issue #107, built with this behaviour in place.
- B5, a key per operation so that an answer that was lost can be asked for again, is decision 11, weighed after this phase (#79).
- The engine's freeze is per view; another view of the same model keeps taking edits, as the outcome concerns one view's own edit.
