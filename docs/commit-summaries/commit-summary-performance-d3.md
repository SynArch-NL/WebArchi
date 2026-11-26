# Commit summary: the editing context split by how often its parts change (performance plan D3, #212)

## Scope

This is workset D3 of the performance plan's phase D, issue #212, split from #73. It is on the branch `perf/212-editing-context` from `main` at `3fd094c`, the merge of #222.

The editing context of a model was one value. Its busy flag, its revision, and the labels of Undo and Redo each made a new value, so every component that used the context rendered again at every step of every edit. Most of them used only its functions, which never change:
- the view editor;
- the tree's rows;
- the property sections.

Besides, the classic view editor activated its view again for every new scene of a read: it set the workbench's active view, set the active diagram, and, with the tree linked, showed the view in the tree again.

## Changes

- **The editing context in four parts** (`apps/web/src/editing/EditingContext.tsx`), each with its own provider and hook:
  - the functions (`EditingActions`, `useEditingActions`), among them `current()`, which reads the stack's state when it is used, such as a menu as it opens;
  - the labels of Undo and Redo (`HistoryLabels`, `useHistoryLabels`), which change with the history and not with the busy flag;
  - the revision and the stale reads (`EditingRevision`, `useEditingRevision`);
  - the stack's state with its busy flag, and the notices (`EditingStatus`, `useEditingStatus`).
- **The combined value is gone.** `useEditing` and the combined `Editing` interface are removed, so that new code cannot subscribe to every change again.
- **Every user takes the parts it shows.**
  - The functions only: the view editors of both shells, the shared view core (`viewEdits.ts`, `connectionEdits.ts`, `touchConnect.ts`), the tree's rows and actions, the property sections and their edits, the dialogs, and the workbench.
  - The revision: the text fields (`useDraft`), the style fields' colours, and the model tree.
  - The labels: the touch shell's `⋯` with Redo.
  - The state: the Undo/Redo controls and their busy indicator, and the message after an edit.
- **The classic view's activation** (`workbench/views/ViewEditor.tsx`) follows the view's identity and viewpoint, not its scenes.
  - The active diagram reads the latest scene through a ref.
  - The outline, which redrew only because the view was activated again, is told of each scene shown (`onSceneShown` beside the core's).
  - The Undo and Redo of the view's context menu are read as the menu opens.

## Archi sources

None.

## Tests

`apps/web/test/editingRenders.test.tsx` (new), in the classic workbench. The renders are counted through what each render calls: `useViewScene` for the view editor, `TreeRows` for the tree, and `useDraft` for the property fields.
- **While Undo's answer is held** and the stack is busy, none of the three renders.
  - Without the split, each of them rendered again: once, once, and four times.
- **After an edit, a read of the view with a new scene** does not activate the view again, and the outline is told of the scene.
  - With the scene back among the activation's dependencies, the view was activated again.
  - Without the outline's notice, the outline was told nothing.

`apps/web/test/editing.test.tsx` and `search.test.tsx` take the functions through `useEditingActions`.

## The agent's review before the pull request

The agent's own review at high effort ran on the work before it was committed. Each finding was first refuted where possible:

1. **The outline no longer redrew after an edit.** It redrew only because each new scene activated the view again. **Fixed:** the view tells the outline of each scene shown while it is the active one, with a test that fails without it.
2. **No application code used `useEditing` any more.** It kept the combined value, a fifth provider, and an interface that would let new code subscribe to every change again. **Fixed:** removed, and the two tests moved to the functions.
3. **The shared view core's comments still named `useEditing`.** **Fixed.**
4. **The commit summary was missing.** **Fixed:** this summary.
5. **The plan did not record D3.** **Fixed:** §4.5 gives D3's result and how it is guarded.
6. **The test's listener on the fixture server stayed when an assertion failed,** and its removal took every listener. **Fixed:** it removes only its own listener, in a `finally`.
7. **The first scene kept as the active diagram's last fallback was said to be redundant.** **Kept:** the type of the scene that the active diagram answers needs a defined fallback. That scene is the view's own while it is active, so nothing outlives the view.

## Validation

- **`pnpm check`** passed before the review's fixes: 3185 unit tests, with 1 skipped, and the performance tests.
- **The smoke stack before the review's fixes**, with HealthyData at `origin/main` `f6071c6`:
  - the S5 measurement;
  - the integration smoke suite: 151 of 151 steps;
  - the full GUI suite: 221 passed and 5 skipped.
- **After the review's fixes:**
  - `pnpm check` passed: 3185 unit tests, with 1 skipped, and the performance tests;
  - on the smoke stack, with the same HealthyData, the S5 measurement and the full GUI suite: 221 passed and 5 skipped.
- **The measurement of the view of 500 objects** (`pnpm measure:drag`, S5, six drags, on the development machine):

  | | D2 | D3 without the outline (before the review's fix 1) | D3 |
  | --- | --- | --- | --- |
  | From the view's answer to the change of its SVG, the median | 82 ms | 40 ms | 71 ms |
  | The same, over the runs | 72 to 91 ms | 34 to 63 ms | 56 to 76 ms |
  | Building the scene | 28 ms | 26 ms | 23 ms |

  - The view editor's renders for the steps of the editing are gone, which the gain from D2 to D3 shows.
  - About 30 ms is the outline, which draws its thumbnail of the 500 objects again in the same task as the view, before the browser paints. Before D3 it did so through the view's activation; now it does so through the scene shown.
  - D4 (#213) draws it after the frame.

## Known limitations and follow-up work

- The outline still draws its whole thumbnail again for every scene shown, in the same task as the view. #213 (D4) draws it after the frame.
- The touch shell's `TouchModel` renders for the labels of Undo and Redo, once per edit, for the `⋯` entry of Redo on a phone. Its view renders along with it.
- The rest of phase D follows in #213 (D4 and D5) and #214 (D6).
