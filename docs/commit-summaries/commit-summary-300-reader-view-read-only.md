# Commit summary: a reader's view is read-only in the diagram engine (#300)

## Scope

Issue #300, a medium finding of the quality review 2026-12 (#333). The touch shell mounted the diagram engine with `readOnly: !canEdit`; the classic shell's view editor passed no `readOnly`. A reader's drag in the classic shell moved the object on the screen; the web then dropped the edit with "You may read this model, not change it.", and nothing put the scene back, because a refused gesture goes back only in the refusal callback of the command stack, which an edit dropped in the web never reaches. The screen showed a state that is not stored until a later read of the view.

The finding was read from the code. It is reproduced here first: the new component test of a reader's view failed on `main` with the object drawn at `(420, 72)` after a drag from `(390, 63)`.

The branch is `fix/300-reader-view-read-only` from `main` at `79ff5f4`.

## Changes

- **`apps/web/src/views/viewEdits.ts`**, the one place where both shells mount the engine: the engine's options that `useViewEdits` hands to a shell's `mount` now hold `readOnly`, from the app-api's `access` on the model (`canEditWith`, the rule that the shells' menus and keys follow already). The scene waits for the read of the model, so the answer is there when the engine is mounted. An effect follows the answer when it changes while the view is open (`setReadOnly`), as when an owner changes the user's role and the model's event stream tells (ADR-0019). The web shows what the app-api answers and decides nothing.
- **`apps/web/src/touch/TouchView.tsx`:** its own `readOnly: !canEdit` is gone; it takes the option from the view's edits like the classic shell. It still mounts the view again when the access changes, as before.
- **`apps/web/src/workbench/views/ViewEditor.tsx`:** a comment; the option arrives with the view's edits, which it spread among the engine's options already.
- **`packages/diagram/src/dom.ts`**, the engine:
  - Read-only is now a state that can change (`Diagram.setReadOnly`): turning read-only ends a gesture under way without its result and takes back the moves by the keys that were not reported yet; a scene held meanwhile is taken into use.
  - Read-only, no gesture and no key changes the scene, in any mode: a mode that creates or connects selects instead and is in hand again once the diagram is editable, and no label is asked to be edited (`onEdit`), neither by a click on the label of a selected object nor by a double click.
  - What selects in a read-only diagram is the host's choice. Without `onSelect`, the selection tool stays as in an editable diagram: a press, Ctrl, Shift, and the marquee, with the view moved by the space bar held or the middle button. That is the classic shell's reader. With `onSelect`, the diagram is the viewer it was: a press reports its target and a drag on the background moves the view. That is the touch shell's reader, unchanged.
  - A double click in read-only mode opens what is under it (`onOpen`), also on its label; before, the engine ignored a reader's double click. On the background it is reported as for an editor (`onOpenBackground`, in the select mode).
  - A double click never zooms: d3-zoom's own listener for it is removed. It reached a viewer's double click on the background, and anyone's with the space bar held, as a default of the library.
- **`docs/adr/README.md`:** a row in the second table for the decisions below. **`docs/touch-shell-plan.md`**, section 2.3: a reader's gestures in the touch shell. **`docs/testing.md`:** the GUI flow's new steps.

### Decisions

1. **A reader's engine in the classic shell keeps the selection tool.** A reader had the marquee and the selection with Ctrl and Shift, which Copy, Select in Model Tree, and the properties of several use; the engine's read-only mode as it was (the viewer) would have taken them, and would have moved the view by a plain drag where an editor draws a marquee. Not chosen: the viewer in the classic shell too; the selection tool in the touch shell's viewer too, which changes what a reader's drag with the mouse does there and is not this issue's.
2. **A double click on the background in read-only mode never zooms, and is the shell's as for an editor.** In the classic shell nothing happens, as for an editor and as in Archi, whose diagram edit part takes no open request (`AbstractDiagramPart` has no `performRequest`). In the touch shell, where an editor's double click or double tap on an empty spot opens the picker, a reader gets the reader's message, as a finger's double tap gave it already; a mouse's double click zoomed in there instead. Not chosen: a zoom on a double click, which the wheel, the pinch, and the zoom's own controls give and which an editor's double click does not do; nothing at all in the touch shell, which would make a mouse and a finger differ.
3. **A double click on an object opens it for a reader, in both shells.** In the classic shell it shows the properties or opens the view of a view reference; in the touch shell it opens the view of a view reference, as the double tap did. Not chosen: leaving the engine deaf to a reader's double click, which kept a reader of the classic shell from opening a view reference that way.
4. **`readOnly` comes from the model's `access` inside `useViewEdits`,** not from a value that each shell passes. Not chosen: a required `canEdit` among the hook's input, which is one more place per shell to get wrong; the hook reads the same answer of the app-api that the shells read.
5. **The engine follows a changed access by `setReadOnly`,** not by mounting the view again. Not chosen: a key on the classic shell's view editor, as the touch shell has, which loses the viewport, the selection, and the tool at a change of role, and would read the view again.

## Archi sources

Nothing is ported. Archi has no read-only diagram editor. Studied for the behaviour: `com.archimatetool.editor/src/com/archimatetool/editor/diagram/editparts/AbstractDiagramPart.java` (no `performRequest`: a double click on the background does nothing), the edit parts that answer `REQ_OPEN`, and `diagram/policies/DiagramLayoutPolicy.java` with its `LockedResizableEditPolicy`, Archi's nearest to read-only: a locked object is selected and neither moved nor resized. No code of draw2d or GEF is used.

## What a reader can start in a view, checked

- A move, a resize, a bendpoint, an end of a connection, and the arrow keys: nothing changes in the engine (unit tests), and nothing on the screen of either shell (component tests; the GUI flow for the classic shell).
- Creating by the palette: a reader has no palette, the engine ignores a creating or connecting mode while read-only, and Quick Add's key is refused by the view's keys as before.
- Renaming in place: the engine asks for no edit, and both shells refused to start one for a reader already.
- A drop from the model tree: never the engine's; the view's edits read what the drop needs and the editing context then drops the edit with the reader's message, and the screen does not change (component test). The drop is still accepted by the view first; see the limitations.
- Selecting, moving the view, zooming, and opening work for a reader: the marquee and Ctrl in the classic shell, the viewer's press and drag in the touch shell, a double click that opens.
- A role that changes while the view is open: the classic shell's engine follows it both ways (component test, through the event stream's `access` message); the touch shell mounts its view again, as before. The reads that the event stream asks for wait while a gesture of the view is under way (the editing context's `hold`), so a role changes between gestures; an edit sent just before is refused by the app-api, and that refusal takes the gesture back as before.

Comparable places: the two mounts of the engine are the only ones (`TouchView.tsx`, `ViewEditor.tsx`). No other part of the web shows an edit before it is stored; the fields of the properties are disabled for a reader.

## Tests

- `packages/diagram/test/dom.test.ts`, "read-only with the selection tool (#300)", ten tests: nothing changes by a drag, a handle, a bendpoint, an end of a connection, or the keys, and no gesture is reported as begun; a creating or connecting mode creates and connects nothing and selects; the selection tool stays (a press, Ctrl, the marquee, the marquee tool, a click on the background); a double click opens, also on a label, and asks for no edit, with the selection tool and as a viewer; a double click on the background is reported and does not zoom, with the selection tool and as a viewer, and neither does an editor's with the space bar held; turning read-only ends a drag under way and takes back unreported moves by the keys, with a held scene taken into use; turning editable again, a drag moves and the tool in hand creates.
- `apps/web/test/readOnly.test.tsx`, four tests of a reader's view in the classic shell: a drag, a handle, and the arrow keys change nothing while the press selects; the selection tool stays and no name is edited in place; a drop from the model tree adds nothing and says why; the engine follows a role that changes from reader to editor and back while the view is open.
- `apps/web/test/touchMenus.test.tsx`: a reader's drag with the mouse moves nothing in the touch shell, a double click on an object renames nothing, and one on an empty spot gives the reader's message and no picker.
- `tests/gui/specs/read-only.spec.ts`: as a reader in the classic shell, a drag of an object and of its handle moves and resizes nothing, the press selects, no message shows, a double click on the background does not zoom, and a marquee selects.

Mutations that make them fail: without `readOnly` at the mount, the reader's drag moves the object in the component test (and in the touch shell's once the follow-up effect is off too); without the effect, the role test fails; with every read-only diagram a viewer, as before, the three tests of the selection tool fail in the engine and two in the web; without removing d3's double-click zoom, the two zoom tests fail with a scale of 2; with the engine deaf to a reader's double click, the opening tests and the touch shell's message fail; with a label's edit asked for, with a creating mode followed, with `editable` not following `setReadOnly`, without its cancel, and without its taking back of the keys' moves, the tests of each fail.

## Validation

- `pnpm check` passed: the generator check, typecheck, lint, formatting, the documents' check, the architecture rules, 3523 unit tests with 2 skipped, and the 20 performance tests. A first run, made while this branch's smoke stack was being built, had two tests of the app-api time out at their 5 s (`read-bounds.test.ts`, the views of a concept, and `session-routes.test.ts`, the local login off); one of them timed out again alone while the smoke run still went on. Nothing of the app-api changed, and the full run after the smoke run passed.
- On a fresh smoke stack with HealthyData at `main` `f6071c6` (`pnpm healthydata:check` confirmed it): `pnpm smoke:integration` passed, 158 of 158 steps, and the GUI flows `read-only.spec.ts`, `diagram-editing.spec.ts`, `views.spec.ts`, `touch-shell.spec.ts`, `touch-shell-edits.spec.ts`, and `touch-shell-picker.spec.ts` passed, 44 tests over the desktop and the three touch projects.
- The finding in a browser: a second run on a fresh smoke stack, with `readOnly` taken out of the mount and the effect that follows it switched off in the working tree, failed `read-only.spec.ts` at the reader's drag, with the object at `translate(456 96)` where the model has it at `translate(390 63)`. The change was put back before the commit.
- Not run: the other GUI flows, which CI runs on the pull request; the touch flows in WebKit (#206); `pnpm compare:archi`, as no drawing changed. The touch shell has no GUI flow of a reader; its reader is covered by the unit tests of the engine and of the touch shell.

## Known limitations and follow-up

- The classic shell's view still accepts a reader's drop from the model tree before the editing context refuses its edit, after reads that a reader's drop does not need; the model tree lets a reader start that drag. Nothing shows that is not stored. Whether a reader's drag and drop is refused earlier belongs with the reader rules of the menus and keys (#306).
- The two shells give a reader different selection gestures in a view: the classic shell the selection tool, the touch shell its viewer, where a press selects one object. That was so for the touch shell before; the row in the decisions index records it.
- An edit that the web drops because the user may not edit still never reaches a view's refusal callback (`EditingContext`'s `run`). The engine no longer makes such an edit, so nothing has to go back; the path stays for the keys and menus of #306.
- The preview gets the change with its next update after the merge.
