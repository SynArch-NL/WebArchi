# Commit summary: drag from the touch shell's folder view onto the view, or into a generated view (iteration 23, #194)

## Scope

Issue #194 comes from the user's feedback during T7 (#175). In the touch shell's folder view (#191), a row's handle dragged what it holds onto folders only. With this workset, what it drags may also leave the folder view:

- onto the open view beside it, as the classic model tree's drop adds it;
- without an open view, into a view generated for an element.

## Changes

- **The drag beside the folder view** (`touch/Browse.tsx`, `FolderView.tsx`):
  - A point outside the folder view's panel (`panel`, which `FolderView` gives) is beside it.
  - The open model judges the point by its place (`OutsideDrop`): the folder view's sheet leaves the rest of the page inert, which takes it out of the browser's hit testing.
  - The label under the finger says what a release does: `Add to View`, or `Generate View For…`. A point where nothing takes the item, such as the bar, shows and does nothing.
  - Over the panel, the drag moves to folders as before; the drop target is now typed, a folder or beside it.
- **The open model decides** (`touch/TouchModel.tsx`):
  - **With a view:** on the view's canvas, an element, a relationship, or a view goes into the view, but not over what lies on the canvas (the details sheet or panel, the action bar, `⤢`) and not the open view itself. The folder view gives way. The view adds the item where it was released, in the container there, through the shared `addFromModel`:
    - an element comes with its connections to what the view shows;
    - a relationship comes with its ends;
    - a view becomes a reference;
    - ARM asks when an element lands in another element's object.
  - **Without a view:** an element asks for a view generated for it. The dialog of `Generate View For…` is the question (`views/generateView.tsx`, as the object's sheet starts it). Its OK generates the view, which opens; its Cancel leaves the model as it was.
  - **A reader** has no handles, as before.
- **The view's request to add** (`touch/TouchView.tsx`, `AddingObject`) now takes the kind of what it adds and an optional point of the window. "Add to Current View" of the object's sheet keeps the middle of the view.
- **Texts:** `touch.browse.drag` is now "Drag {{name}}", as a handle drags to a folder or the view; `dropOnView` and `dropGenerate` are new.
- **Documents:** `docs/touch-shell-plan.md` §2.6 and `docs/testing.md`.

## The agent's review before the pull request

The agent's own review at high effort ran on this workset before it was committed. Each finding was first refuted where possible. These were fixed in it:

1. **A drop counted anywhere on the stage,** also over the details panel or sheet, which hid where the object went. Only the view's canvas takes it now, and not where the details sheet or its panel lies over it.
2. **The open view's own row offered `Add to View`,** which adds nothing, as a view does not refer to itself. It offers nothing now.
3. **The folder view's edge was found by the nearest dialog in the page.** `FolderView` now gives its panel.
4. **The drop target was a string with an unchecked cast.** It is typed now.
5. **The plan said that a phone adds through the object's sheet,** which offers `Add to Current View` for elements only. It names the picker too now.
6. **Only an element was dragged in the tests.** They now drag a view, which becomes a reference, the open view itself, and a relationship without a view, which generates nothing.

Refuted or kept:
- *An element dropped on a sketch view is offered.* Kept: the classic shell's drop and the touch shell's picker add to any view alike, and the touch shell decides nothing that the classic shell does not.
- *`drop` repeats checks of `at`.* They narrow the item's type. The action itself comes from `at`, at the release.
- *The validation was a placeholder.* It is filled in.

After the review, the first GUI run showed that a drop on the view added nothing on a tablet and a PC. The review's fix judged the element under the point, which the browser does not find under a modal sheet, as React Aria makes the rest of the page inert. The point is judged by the boxes of the canvas and the details sheet now.

## Deviations from the issue

The issue's question is the dialog of `Generate View For…` itself, so that one dialog asks it rather than two. The issue says so now.

## Archi sources

Nothing is ported. The drop is the classic model tree's, after Archi's ArchimateDNDEditPolicy (`addFromModel`, `packages/editing/src/tree-drop.ts`), and Generate View For… is GenerateViewAction's (`views/generateView.tsx`), both unchanged.

## Validation

- **`pnpm check`** passed: 3098 unit tests, with 1 skipped, in 266 files, and the performance tests. They include the new tests of the drop beside the folder view in `apps/web/test/touchModel.test.tsx`:
  - an element onto the view, at its release;
  - another view as a reference, and the open view itself, which offers nothing;
  - nothing off the canvas or over the details sheet;
  - Generate View For… without a view, cancelled;
  - a relationship without a view, which generates nothing.
- **The smoke stack**, with HealthyData at `origin/main` `2bd69b6` and the build fix of #196 in the tree, not in this commit:
  - **The model's GUI flows** passed, 11 of 11, with the new flow on `touch-tablet` and `touch-pc`.

    Two runs before that failed, and both were fixed:
    - the review's first form of the drop, which judged the element under the point, failed on a tablet and a PC (see the review);
    - the flow measured the point beside the folder view before the folder's list was read, and the panel then grew over it on a tablet.
  - **The integration smoke suite** passed 151 of 151 steps.
  - **The full GUI suite** had 170 passed and 5 skipped.

## Limitations and follow-up

- On a phone, the folder view covers the view, so a drag cannot leave it. There, the picker's "In this model" and `Add to Current View` of an element's sheet add to the view.
- A drag does not scroll the view or move it; the drop lands on what the view shows.
