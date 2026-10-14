# Commit summary: iteration 11, a gesture goes on when the view is read again

## Scope

On the branch `iteration11`, at the user's request: a drag, a resize, or moves by the arrow keys are no longer broken off by a read of the view that arrives meanwhile. The view is read again after every edit, so a gesture started right after an edit, before that read had come, was lost: the object snapped back without a message. The user chose, out of three options, to let the gesture go on (2026-10-14); the other options were to carry the gesture over onto the new read, and to keep breaking it off with a message.

## Decision

Recorded in ADR-0008 (Consequences) and in the decisions of `docs/todo.md`:

- A read that arrives during a drag, a resize, or moves by the keys not reported yet is held; the gesture goes on with the scene it started on.
- When the gesture ends without a change (a click, Escape, a move back), the held read is shown. When it made an edit, the held read is dropped, since the read after that edit follows; if the edit turns out to store nothing, the newest read is shown at once.
- The gesture's operation expects the versions of the read the gesture started from, not those of a read that came meanwhile, so that a change by someone else in between still meets `409 ConflictingChange` (ADR-0014); the client's own earlier edits are allowed for as before (`ownVersions`).
- A marquee and a creation from the palette go on over a new read, which is shown at once; drawing a connection (iteration 12) still ends.

Archi has no counterpart: its model changes run through the command stack in the user interface's one thread, so no change from outside arrives during a GEF drag.

## Main changes

**`packages/diagram/src/dom.ts`:** `update` holds a scene during a drag, a resize, or pending moves by the keys, and takes it at once otherwise (`takeScene`); every gesture that ends calls `endGesture`, which shows a held scene when the gesture changed nothing; `onChange` also gives the scene the gesture started on; the new option `onSceneShown` reports a scene taken into use; taking a scene removes from the selection what the scene lacks and reports that through `onSelectionChange`; a press whose object is gone selects nothing on release.

**`apps/web/src/workbench/views/ViewEditor.tsx`:** the versions of every read are kept by its scene, and the edits of the view expect the versions of the read the engine shows (`versionOf`); the comparison of a gesture uses the scene the gesture started on; selecting and naming a new object waits until the read that holds it is shown (`onSceneShown`); a gesture that stores nothing shows the newest read.

**`docs/adr/0008-diagram-storage.md`**, **`docs/todo.md`:** the decision.

## Tests

- `packages/diagram/test/dom.test.ts`: a read during a drag lets the drag go on and is dropped after the drag's change, reported with the scene it started on; a read during a press that ends without a move is shown on release, with the selection kept; a read during a resize lets the resize go on and is shown when Escape cancels it; a read during a marquee is shown at once and the marquee still selects; a read without a gesture is shown at once and leaves the selection what it still has. Two tests of the old behaviour are changed deliberately: a scene from outside no longer cancels a drag (a mode change still does), and moves by the keys not reported yet are reported at rest instead of dropped.
- `apps/web/test/views.test.tsx`: the view read again during a drag of Client, with another version of Client: the drag is sent as one setBounds that expects the version of the read it started from. It fails on the code before the change, where the drag was broken off and nothing was sent.
- `tests/gui/specs/diagram-editing.spec.ts`: on an imported copy of Archisurance, Client resized at once after a move, without waiting for the read, slowly enough that the read comes during the resize; both edits are stored without a message, and both are undone.

## Validation

- **`pnpm check`:** passed: generation, typecheck, lint, formatting, architecture, 1382 unit tests in 116 files (the 54 of the engine and the 42 of the views among them), and the 6 performance budgets.
- **GUI tests:** the full suite, 51 of 51 (5.8 minutes), on the smoke stack rebuilt with this change (`pnpm stack:test:up`), with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`); the new flow five more times (5 of 5). The GUI flow was not run against the code before the change; whether the read lands during its resize depends on timing, while the web test above makes it land there for certain and fails on the old code.
- **Integration smoke:** not run again: no app-api, contract, fixture, or semantic change.
- **Preview:** updated with `pnpm stack:preview:update`, install profile `demo` and its data kept.
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- While a read is held, the other open panels (the tree, the Properties) already show it; only the view waits for the gesture.
