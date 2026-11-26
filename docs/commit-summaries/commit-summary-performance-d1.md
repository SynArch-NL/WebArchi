# Commit summary: the scene of a view keeps what did not change after a read (performance plan D1, #210)

## Scope

This is workset D1 of the performance plan's phase D, issue #210, split from #73. It is on the branch `feat/210-scene-keeps-objects` from `main` at `bc95561`, the merge of #208.

Every read of a view built a new scene, whose objects were all new. The diagram engine draws a scene's objects and connections by their identity (`keyedLayer` in `packages/diagram/src/dom.ts`), so it drew every node of the view again after every edit.

## Changes

- **The scene keeps what did not change** (`apps/web/src/views/keepScene.ts`, new; `views/viewScene.ts`).
  - Both shells build a view's scene in `useViewScene`. Each new scene is now compared with the one built before, by the ID of each object and connection, with the same structural sharing that the reads have (TanStack Query's `replaceEqualDeep`).
  - An object or a connection equal as a whole is the object it was, so the engine leaves its node alone. "As a whole" covers:
    - what is drawn of it, the line jumps included;
    - what the engine works with: its container, its bounds, and the element or the ends it refers to.
  - Of an object that differs, the parts that are equal are kept. A moved object keeps its figure and its label, so the engine only moves its node.
  - An object moved into another container is a new object, as its container differs. A line whose jumps a moved route changes is new.
- **The engine draws an object again when its style changed** (`packages/diagram/src/dom.ts`). It used to move a node only when figure and label were the same objects as before. It now also requires the same style, as the label is drawn with the style's font, colour, and ghosting (`drawObject`). With kept figures and labels, a change of the font colour alone would otherwise not have been drawn.
- **An image is loaded from the address of its bytes** (`api/queries.ts`, `imageLoadUrl`).
  - Before an image of a view loads, its version is asked: the `ETag` that the image route answers (`HEAD`), a hash of its bytes. The version is put in the address.
  - Equal bytes keep their address, in every view and at every load.
  - An import that puts other bytes under the same path gives a new address. The objects that show the image are then new, and the browser loads the new bytes, which it would not do for an address it loaded before.
  - Without a version, as when the route does not answer, the plain address.
- **The drag measurement** (`tests/gui/measure/drag.spec.ts`, S5) gives two more fields:
  - `drawnAfterReadMs`: the time from the view's answer to the first change of its SVG, nothing when the read changed nothing that shows;
  - `sceneMs`, in its summary.
- **Documents:**
  - `docs/testing.md`: the new GUI flow and the measurement's fields;
  - `docs/performance-plan.md` §4.5: the split of #73 and D1's result.

## Archi sources

None: the drawing of a view is unchanged.

## The agent's review before the pull request

The agent's own review at high effort ran on the work before it was committed. Each finding was first refuted where possible:

1. **A change of the style alone was not drawn.** The engine only moved a node whose figure and label were kept, but it draws the label with the style. **Fixed** in the engine, with a test that fails without the fix.
2. **The load count gave an image a new address at loads where its bytes had not changed:** a first load in another view, a changed set of paths, a read again after the cache dropped it. Those meant needless downloads and redraws. **Fixed:** the address carries the version of the bytes (`ETag`).
3. **The first load used the plain address,** which another part of the page may have loaded with older bytes. **Fixed** by finding 2.
4. **The GUI flow could pass without the read shown.** **Fixed:** it waits for a scene built after the view's answer arrived, as the browser's timings say.
5. **No test of a drag from a scene that a read kept.** **Fixed:** the GUI flow drags twice.
6. **No commit summary, and `docs/testing.md` without the new flow.** **Fixed.** The comment of `invalidateModel`, that images stay, still holds: an ordinary edit does not read them again, and an import does (C1).
7. **The keeper runs in the render** (`useMemo`), so a render that React drops can leave it at a scene that was never shown. **Kept:** the engine compares identities with what it drew, so such a scene costs at most a redraw, never a wrong drawing.
8. **The count of loads grew for the page's lifetime.** **Fixed** by finding 2: there is no count.
9. **The measurement counted a read that changed nothing as drawn at once.** **Fixed:** it gives no time then.

## Validation

- **`pnpm check`** passed: 3156 unit tests, with 1 skipped, and the performance tests. The new tests:
  - `apps/web/test/keepScene.test.ts`, with six tests:
    - equal input gives the same objects;
    - a moved object keeps its figure and label, and the others are kept;
    - a connection is kept only when equal as a whole, and the lines whose jumps change are new;
    - an object moved into another container is new;
    - an image loaded from another address draws its object again;
    - another view keeps nothing.
  - the engine's `dom.test.ts`: an object whose style alone changed is drawn again;
  - `views.test.tsx`: an image's address carries the version of its bytes.
- **The smoke stack**, with HealthyData at `origin/main` as it moved that day (`63b4c01`, `888e86f`, and `0532da9`, as named):
  - **Without D1's code** (`63b4c01`), the new `redraw.spec.ts` failed, as every object's node was drawn again (39 of them).
  - **With D1, before the review's fixes** (`63b4c01`):
    - `redraw.spec.ts` passed;
    - every touch shell flow: 73 passed and 5 skipped;
    - the integration smoke suite: 151 of 151 steps;
    - the full GUI suite: 201 passed and 5 skipped.
  - **After the review's fixes:**
    - `redraw.spec.ts` passed, and every touch shell flow: 73 passed and 5 skipped (`888e86f`);
    - the integration smoke suite: 150 of 151 steps. The one failure is the contract step, which HealthyData's `888e86f` broke for every branch, and which #216 (#217) follows;
    - the full GUI suite: 201 passed and 5 skipped (`0532da9`, whose change leaves the contract alone).
- **The measurement of the view of 500 objects** (`pnpm measure:drag`, S5, six drags, the median of the last five, on the development machine), with the same measurement before and after:

  | | Before D1 | With D1 |
  | --- | --- | --- |
  | From the view's answer to the change of its SVG | 119 ms | 78 ms |
  | Building the scene | 19 ms | 25 ms |
  | From the release until everything is read | 578 ms | 581 ms |

  The scene costs 6 ms more for its comparison, and the drawing after it costs 41 ms less.
- **The golden images** of the GUI suite's visual check are unchanged: the drawing is the same.

## Limitations and follow-up

- A connection whose line changed is still drawn anew: D2 (#211) updates it in place.
- The keeper runs in the render (review finding 7).
