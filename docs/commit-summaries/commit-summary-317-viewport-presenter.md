# Commit summary: the viewport presenter is a module of its own (#317)

Refs #317. The second of its pull requests, and the first of scope item 3: the split of `packages/diagram/src/dom.ts` along the seam that ADR-0012 names.

## Scope

- **One of the four parts** moves out of `mountDiagram`: the viewport presenter, which shows the right part of the view. The renderer, the touch recogniser, and the gesture controller follow, each in a change of its own.
- **Nothing behaves differently:** no gesture, no drawing, no frozen file, and no number of the pinch changes.

Not in this change: the other three parts, and scope item 4 (the shared helpers, and the parsing of fonts and features).

## Changes

- **`packages/diagram/src/viewportPresenter.ts`** is new. Its head says what it owns, which of its functions writes that, and which way the calls go.
  - `createViewportPresenter` holds the viewport that is set, the one that a pinch shows with its times, and the one that the host heard of last.
  - `createPicture` holds the stage and the layer of a pinch, and writes the page for it.
  - `listenToZoom` holds all of d3-zoom.
  - `viewportCalls` has the calls of the host that move the view, `fit`, `zoomTo`, `panTo`, and `reveal`. It keeps nothing.
- **`packages/diagram/src/dom.ts`** makes the presenter, gives it three functions (`mouseMoves`, `redraw`, `onViewport`), and reads the viewport from it. `mountDiagram` goes from 1,981 lines of code to 1,791, as the lint rule counts them. No function of the new module has more than 119, so `eslint-suppressions.json` gets no entry. The two of `dom.ts` stay (`mountDiagram`, `showSelection`).
- **`docs/adr/0012-diagram-engine.md`:** the new part, "Who calls whom", who writes what, three more precise places, two rules with their tests, and the split with its first part done.
- **Tests:** `packages/diagram/test/viewport-presenter.test.ts` is new, with 33 tests. 22 mutants in `scripts/lib/mutants.mjs`, and a paragraph in `docs/testing.md`.

No Archi source was ported.

## What moved, and what did not move as it was

199 lines of code are the same in the new module, apart from their indentation. The pull request lists the blocks and every other line. The kinds of lines that are not a pure move:

- **Reading the viewport:** `viewport` is `presenter.viewport` in `dom.ts`, or `const { viewport } = presenter;` at the head of a function that reads it often.
- **Functions that were closures** take what they used as parameters: `drawBeyond`, `drawWithin`, and `covers`.
- **Three calls back** in the place of direct ones: `redraw(scaled)` for `showSelection()` and `showGrid()`, `mouseMoves(event)` for the part of d3-zoom's filter that is about the mouse, and `onViewport`.
- **The pinch** is cut in two: `dom.ts` holds the gesture and knows where its fingers are, and the presenter makes the viewport from them.
- **`destroy`** ends the listeners of the engine before the presenter's part instead of in the middle of it. Nothing can happen between the two.

## Choices

1. **One module in this change.**
   - **Chosen:** the presenter alone. It has the fewest ties to the rest, and a reviewer can hold the old and the new text side by side.
   - **Not chosen:** the presenter and the renderer together. They meet in one call (`redraw`), so nothing is gained by moving both at once, and it would move about 700 lines.
2. **What an owner of state is in the code.**
   - **Chosen:** a function that holds its state and returns what others may call. The state cannot be written from outside, and the lines move as they are.
   - **Not chosen:** a class with private fields. Every line would change, with `this.` before each name.
3. **The calls of the host move with it** (`fit`, `zoomTo`, `panTo`, `reveal`).
   - **Chosen:** in the presenter's module, but outside its state: they only read the viewport and set another.
   - **Not chosen:** left in `mountDiagram`, which has to become short in the end.

## Tests

- **The guards were written against the engine before the move.** 105 one-line changes to the lines that move were tried on it with its 445 tests: 40 went unnoticed. Among them: the limits of the wheel, the drag of the mouse in a viewer, the sides that a picture leaves bare, the place of the SVG element after a pinch, and the start from a viewport other than the first one.
- **With the 33 new tests**, which all passed on the old engine, two went unnoticed. Both change nothing: d3-zoom asks for the size of the area only with limits on where the view may go, which the engine does not set; and a wait that has ended is forgotten twice.
- **After the move**, the same changes and nine to the new wiring gave the same: those two, and one that swaps the two fingers at the start of a pinch, which is the same pinch.
- **The old and the new engine side by side:** random sequences of 40 steps (presses, moves, releases, the wheel, the drag of the mouse, keys, frames, waits, and calls of the host), comparing after each step the scene, the selection, both viewports, the styles of the host, the stage, and the SVG element, and every report to the host. 4,200 of 4,200 were the same with one pointer, and 4,200 of 4,200 with several fingers. This comparison is not committed.

## Validation

- `pnpm check`: passed (6,674 tests in 413 files, 2 skipped, and the 32 timed tests). After it, one comment at the head of `packages/diagram/src/dom.ts` changed; the format, the lint rules, the types, `pnpm docs:check`, and the package's 478 tests passed again.
- **The smoke suite** on a clean smoke stack with Trilibre `main` at `0c7ab0c`: `pnpm smoke:integration` passed (173 steps).
- **The GUI specs of the drags, the touch gestures, and the visuals** on the same stack: 89 passed, 4 skipped. They are `diagram-editing`, `connections`, `quick-edits`, `read-only`, `redraw`, `select-actions`, `selection`, `touch`, `touch-shell`, `touch-shell-edits`, `touch-shell-connect`, `touch-shell-tools`, `touch-shell-views`, `touch-shell-many-views`, `views`, and `visual`.
- **The time per pointer move** in a scene of 500 objects, without a browser, the median of eleven runs, before and after: a drag 0.72 and 0.68 ms, a marquee 0.05 and 0.05 ms, a hover 0.04 and 0.04 ms, a finger's move of the view 0.09 and 0.09 ms, a pinch 0.02 and 0.02 ms.
- Not run: `pnpm measure:drag` and `pnpm compare:archi`. No figure, route, or label is drawn differently, and the frozen drawings are unchanged.

## Known limitations and follow-up

- **The renderer** is the next part, then the touch recogniser and the gesture controller. ADR-0012, "The split", has the plan, and #317 the next step.
- `mountDiagram` and `showSelection` stay on the list of long functions until then.
