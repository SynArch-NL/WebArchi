# Commit summary: the editing core of a view, shared by both shells (iteration 23, T3, workset 1)

## Scope

The first workset of #171 (T3), on the branch `feat/171-touch-shell-edits` from `main` at `b6d5a6a` (the merge of #182). The touch shell edits views from T3 on, with the same edits as the classic shell: their order, their guards against the view's reads, the held scenes, the versions they expect, ARM, and the deletes (performance plan, phases B and C; ADR-0008, ADR-0014). Those lived in the classic view editor. `docs/touch-shell-plan.md` §2.8 asks that logic which the touch shell needs moves to a shared module without a change of behaviour, in the issue that first needs it. This workset does that and nothing else; the touch shell's edits follow in the next workset of the same pull request.

## Changes

- **`apps/web/src/views/viewEdits.ts`** (new): `useViewEdits`, the non-visual editing of a view, moved out of `workbench/views/ViewEditor.tsx`. It holds:
  - the order of the view's edits and their guards (`guardedInOrder`, `send`, `runEdit`, `settled`), with the reads against them (`ViewReads`), the generation that drops the edits that wait behind a refused one, and the holds on the reads while a gesture is under way;
  - the versions of the read shown (`versionOf`), and the effect that hands a read to the engine, holds the scene of a gesture, freezes the view after an edit whose outcome is not known, and asks for a failed read again;
  - the edits that the engine reports (`onChange`, `onSceneShown`, `onGesture`): moves, resizes, a new container, and bendpoints, with ARM for a nesting;
  - ARM's question (`armQuestion`, `answerArm`), which each shell asks in its own way;
  - a new object at a point (`createAt`), objects of the model tree added at a point (`addFromModel`), a rename in place (`startRename`, `rename`), Delete from View (`deleteFromView`), and Delete from Model (`deleteFromModel`), whose question each shell asks;
  - the selection of new objects once a read shows them (`selectWhenShown`, `selectWhenRead`).

  The shell gives the hook the engine's mount with its own options (`mount`), what a selection does, and what happens when a view is gone or a delete takes views along. The hook imports nothing of either shell's own screens.
- **`apps/web/src/editing/deletes.ts`** (new): the non-visual part of a delete with its question, shared by the model tree's Delete and Delete from Model in a view.
  - `prepareDelete` reads the versions that the delete expects and the impact of the app-api's dry run.
  - `runDelete` runs it once confirmed and closes the views that it deleted, also when it is redone.
- **`workbench/views/ViewEditor.tsx`** (3,631 to 2,571 lines) uses the hook. It keeps:
  - the engine's mount with the palette's tools, the connections, the reconnect, the Magic Connector;
  - copy and paste, alignment and order, the router, the Format Painter, and Find/Replace in the view, which use `runEdit`, `selectWhenRead`, and `settled`;
  - the label editor, the ARM dialog, the menus, and the keys.
- **`workbench/tree/removeAndDuplicate.tsx`**: `useDelete` uses `deletes.ts`, and asks a question prepared elsewhere with `ask`, which replaces the label that only the view passed to `start`.
- **`views/viewScene.ts`** exports the type `ViewScene`.

## Behaviour

The moved code is the same, with its names and comments. The changes are only in what calls it:

- The hook is called early in the editor, so its effects run before the editor's own: the tab's title, the registration with Find/Replace, and the active view. Those are independent of the engine's mount, and their cleanups do not use the engine.
- The palette's tool returns to selection after the creation was asked for, in the same render as before.
- Delete from Model reaches its dry run a few microtasks later, through the shared functions.

## Archi sources

Nothing is newly ported. The moved code keeps its references to Archi's diagram editor (`archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/`: the layout policy's commands, `CreateNestedArchimateConnectionsWithDialogCommand`, `CreateDiagramArchimateObjectCommand`, `ArchimateDNDEditPolicy`, `DeleteFromModelAction`) in its header comment.

## Validation

- `pnpm check` on this workset alone: green (256 test files, 3,011 tests passed and 1 skipped; the 20 performance tests).
- The smoke stack with HealthyData at `origin/main` `b9b68fa` (`pnpm healthydata:check`): `pnpm smoke:integration` 151 of 151 steps, and `pnpm test:gui` 131 passed and 2 skipped (the switch between the shells runs on the PC only), the classic shell's suite unchanged. They ran on this workset without the touch shell's edits of the next.

## Limitations and follow-up

- The touch shell's edits on this core: the next workset of #171.
