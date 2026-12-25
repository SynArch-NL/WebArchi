# Commit summary: the diagram engine's design is written down, and its gestures are one state (#317)

Refs #317. The first of its pull requests: scope items 1 (the design) and 2 (the gesture as one state).

## Scope

- **The design.** ADR-0012 described an engine of 561 lines and what was planned for it; the engine has about 4,400 lines today. What was written nowhere: its layers, what it keeps and until when, who writes what, the states it can be in, and which test holds which rule.
- **The gestures.** The ten kinds of gesture were ten variables in `mountDiagram`, each empty or set. That at most one was set was assumed. A new gesture had to be added in six places, and a cancel had to name each one.
- **The waiting moves.** That the pointer moves that wait for their frame are handled before anything else was a call at the start of 23 functions.

Not in this pull request: the split into modules (item 3), and the shared helpers and the parsing of fonts and features (item 4).

## Changes

- **`docs/adr/0012-diagram-engine.md`** is written anew as a living description, the form that the owner chose on #311: the decision with its reasons, the words, the parts, the layers on the screen, who writes what, the way from a pointer move to the screen, what is kept with its keys, the states, the gestures, the pinch as a state machine, the rules with their tests, the plan of the split, the limits, and a dated list of changes. Every statement was checked against the code.
- **`packages/diagram/src/dom.ts`:**
  - One variable `gesture` holds the gesture under way, a union told apart by `kind`: `drag`, `resize`, `bend`, `reconnect`, `connectHandle`, `connect`, `marquee`, `create`, `pan`, and `pinch`. Two presses that had variables of their own beside them are kinds too: `click`, on what is selected already, and `background`, a viewer's. The guides and the drop target are part of the drag.
  - One table, `gestureRules`, says what each kind does with a move, its release, a scene from outside, and an end without a result, and what feedback it draws. A kind without its entry does not pass the type check.
  - `cancelGesture` empties the variable. A gesture that changes the scene holds the scene that it began on as `base`; by that `cancelGesture`, `update`, and `nudge` know it.
  - Events are registered with `listen` and the host's calls pass through `eachAfter`; both handle the waiting moves first. `destroy` ends all listeners through one `AbortSignal`.
  - `onPointerDown`, `handleMove`, and `release` are now short functions; three of the file's five entries leave the list of long functions (`eslint-suppressions.json`; the repository's total goes from 81 to 78).
- **Doc comments** that stood apart from their functions are back with them: four in `dom.ts`, one in `packages/diagram/src/interactions.ts` (`objectAt`), and one in `packages/notation/src/draw.ts` (`drawSceneConnection`).
- **Tests:** `packages/diagram/test/one-gesture.test.ts` is new, with one test each in `frames.test.ts` and `touch.test.ts`. Thirteen mutants in `scripts/lib/mutants.mjs`, and a paragraph in `docs/testing.md`.

No Archi source was ported, and no drawing changed.

## Choices

1. **Two pointers.** One variable cannot hold two gestures, so it had to be decided what a press does while another pointer's gesture is under way.
   - **Chosen:** the press ends that gesture without its result, as a second finger does when a pinch begins, and a gesture takes the moves and the release of its own pointer only. It ends a defect too: the second pointer's drag began from the scene that the first one showed, so the first one's move stayed on the screen and was never reported to the host.
   - **Not chosen:** the press begins nothing until the first gesture ends. A hand that rests on the screen would then keep the pen from working.
   - **Not chosen:** a finger's move of the view beside another gesture, as worked before for a pen and a finger. It keeps two gestures at once, which is what the issue removes.
   - Both shells turn the pinch on, so two fingers were a pinch before and are one now. What changes is a mouse or pen together with a finger.
2. **The union with a table of rules.**
   - **Chosen:** data in the union and what a kind does in one table by kind, so that the type check asks for the entry of a new kind.
   - **Not chosen:** a `switch` over the kinds in each place, which leaves a new gesture in as many places. **Not chosen:** a gesture as an object with functions of its own, which gives up the union that the issue asks for, and makes new functions at every press.
3. **The waiting moves by the way in.**
   - **Chosen:** `listen` and `eachAfter`, with the exceptions named beside them: the reads of the host, `destroy`, the move itself, and the three events that let go of the space bar.
   - **Not chosen:** no exception for those three events. It would be simpler, but they did not handle the moves before.

## Tests

- **The guards were written against the old engine first.** Of the 148 tests of `one-gesture.test.ts`, 127 pass there. The other 21 are about a second pointer, which is choice 1.
- **One-line changes to the old engine** that its 263 tests did not notice: a cancel that keeps a click, a viewer's press, a tap, or a long press; a cancel that keeps the guides, the drop target, or a cursor; a press on a connection's end or a bendpoint that begins a second gesture; a finger that moves the view of a frozen diagram and selects as well; and 21 of the 23 calls that handle the waiting moves. The new tests notice each. One change is left that changes nothing: a cancel marks the fingers of a pinch as spent, which they are already.
- **One-line changes to the new engine:** 47 tried, each noticed, six of them only after a test was added. Among them: the variable not emptied by a cancel (97 tests fail) or by a release (18), the second pointer's press that ends nothing (12), `listen` (18) or `eachAfter` (16) without the moves, and a gesture that follows any pointer (13).
- **The old and the new engine side by side:** random sequences of 40 steps (presses, moves, releases, lost and cancelled pointers, keys, frames, waits, and calls of the host), comparing the scene, the selection, the viewport, the feedback, the cursor, and every report to the host after each step. This comparison is not committed.
  - With one pointer, 9,999 of 10,000 sequences were the same. In the other, a pen pressed what was selected already and lost its capture: the old engine still reported a long press half a second later, and the new one ends the press, as #328 asks for every gesture.
  - With two and three fingers and the pinch on, as in both shells, 10,000 of 10,000 were the same.

## Validation

- `pnpm exec vitest run` in `packages/diagram`: 413 passed (263 before).
- `pnpm mutants` for the thirteen new ones: 13 killed.
- The time per pointer move in a scene of 500 objects, without a browser, the median of nine runs: a drag 1.20 ms (1.27 before), a marquee 0.08 ms (0.07), a hover 0.03 ms (0.04), a finger's move of the view 0.06 ms (0.05).
- `pnpm check`: passed (5,999 tests in 390 files, and the 32 timed tests).
- **The smoke suite** on a clean smoke stack with Trilibre `main` at `0c7ab0c`: `pnpm smoke:integration` passed (169 steps).
- **The GUI specs of drags, connections, resizing, keys, a reader's view, and touch** on the same stack (`diagram-editing`, `connections`, `quick-edits`, `read-only`, `redraw`, `select-actions`, `touch`, `touch-shell`, `touch-shell-edits`, `touch-shell-connect`): 56 passed, 1 failed, 4 skipped.
  - The failure was the Magic Connector's test in `connections.spec.ts`. It clicked with the tool before the relationship rules had loaded. The view then lets no connection start, says nothing, and keeps the tool in hand.
  - In a second run on a new stack, a temporary test held the rules back by 4 seconds. It ended in the same state each of five times, and the same clicks opened the menu once the rules were there. The rules came 0.1 to 0.4 seconds before the click otherwise. All of `connections.spec.ts` passed five times over.
  - The test does not wait for the rules, and this change does not touch that. It is work of its own: #565.
- Not run: `pnpm measure:drag` and `pnpm compare:archi`. No figure, route, or label is drawn differently, and the frozen drawings are unchanged.

## Known limitations and follow-up

- **The split** (item 3) and **the helpers** (item 4) follow under #317. ADR-0012 holds the plan of the split.
- The index of the decisions still says that a decision is not rewritten. That sentence, and the other ADRs, are #311's.
- `showSelection` and `mountDiagram` stay on the list of long functions until the split.
- The Magic Connector's test that does not wait for the rules is #565.
