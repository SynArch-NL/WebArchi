# Commit summary: the details sheet follows a swipe on a phone (#226)

## Scope

Issue #226, in milestone Iteration 23. The branch is `feat/226-sheet-swipe` from `main` at `70afd56`, the merge of #224.

Below 1024 px, the details sheet of Modern UI covers the bottom of the view. Until now only the small `▴`/`▾` button in its head opened and folded it. The user asked on 2026-11-26 for a phone's usual gesture: a swipe up opens the sheet, and a swipe down folds it again.

## Changes

- **The swipe** (`apps/web/src/touch/sheetSwipe.ts`, new): a finger moved vertically on the sheet's head drags the sheet between its two heights, folded (the head) and expanded.
  - **While the finger moves,** the sheet follows it, on the element itself, so that its body does not render for every move. From folded, its body shows as it comes up, and the sheet lies over the view's controls (the action bar, the message after an edit), which give way to it once it expanded.
  - **On the release,** the sheet settles on the nearer height. A flick, from 0.5 px/ms upward or downward, settles in its direction instead.
  - **The expanded height** that the release compares with is the sheet's own height when the swipe began expanded. From folded, it is the height where the sheet stopped growing, as a short body does, and the most otherwise.
  - **The speed** is taken over the last 100 ms, from the events' own times, as the browser may hand several moves over at once.
  - **A move shorter than 16 px, or more sideways than vertical, is no swipe.** That is beyond the browser's own slop of a tap, so a tap on the head's button that wavers still toggles it.
  - **A mouse released outside the head** before it swiped leaves no swipe behind.
  - **Pointer capture:** the head takes the finger's events once a swipe begins. No click toggles the button after a swipe: a finger that moved sends none, and a mouse's click goes to the head.
  - **The sheet's state stays its owner's** (`onOpenChange`). Back (#220) and the rest follow a swipe as they follow the button.
- **The head** (`touch/DetailsSheet.tsx`, `touch/Touch.module.css`):
  - it shows a grip, a short bar at its top, below 1024 px only;
  - it has `touch-action: none` and `user-select: none` below 1024 px, so that a vertical move swipes the sheet, not the page, starts no pull to refresh, and selects no text.
- **From 1024 px**, the panel beside the view takes no swipe.
- **The GUI tests' fingers** (`tests/gui/touch.ts`): `flick`, a quick move that lifts while it moves.
- **Documents:**
  - `docs/touch-shell-plan.md` §2.2: the swipe;
  - `docs/testing.md`: the new flow.

## Archi sources

None. Archi has no bottom sheet; this is the touch shell's own behaviour.

## Tests

- `apps/web/test/sheetSwipe.test.ts` (new):
  - what is a swipe;
  - the expanded height;
  - the speed over the last 100 ms, and none after a rest;
  - the settling by the nearer height or a flick.
- `tests/gui/specs/touch-shell-sheet.spec.ts` (new), in the three touch projects:
  - **below 1024 px:**
    - a swipe up expands and a swipe down folds;
    - a short swipe returns to its height;
    - a flick of the same height goes its way;
    - the view neither pans nor loses the selection;
    - the button still toggles;
    - back folds a sheet that a swipe expanded;
  - **on the PC:** the panel does not follow a swipe.

## The agent's review before the pull request

The agent's own review at high effort ran on the work before it was committed, after the first stack runs. Each finding was first refuted where possible; none could be:

1. **An expanded sheet with a short body folded on a short swipe**, as the release compared its height with the most expanded height. **Fixed:** the expanded height compared with is the sheet's own, with unit tests.
2. **A mouse released outside the head before the slop** left the swipe's start behind, and a later hover swiped the sheet. **Fixed:** a move without a pressed button ends it.
3. **A slop of 8 px took a wavering tap on the head's button for a swipe**, which then got no click. **Fixed:** 16 px, beyond Chromium's 15 px.
4. **While a swipe from folded raised the sheet, the action bar and the message after an edit lay over it.** **Fixed:** the swiped sheet lies above them.
5. **Every move rendered the sheet's whole body.** **Fixed:** the height is set on the element, and the state changes only when a swipe begins and ends.
6. **The heights were copied from the styles by hand.** **Kept, with a test:** the browser answers a percentage of a computed `max-height` as it is, so the heights cannot be read from the styles. A unit test holds them equal to the style rules.
7. **No flow swiped an expanded sheet a short way.** **Fixed:** the GUI flow does, up and down.
8. **No known limitations, and no issue for the plan's third height.** **Fixed:** below, with #229.
9. **`touch-action: none` held at every width,** although the panel beside the view takes no swipe. **Fixed:** below 1024 px only.
10. **A mouse's vertical drag selected the title's text.** **Fixed:** `user-select: none` below 1024 px.

## Validation

With HealthyData at `origin/main` `f6071c6`:
- **Every touch shell flow** with the final code: 92 passed and 5 skipped. Its run of the new flow used the test's earlier order; see below.
- **The test's flick.** The flick of the test's first version covered 40 px in four moves.
  - Chromium hands the test's touch moves over one a frame, so that flick took about 80 ms: 0.38 px/ms, below a flick.
  - A probe of the pointer events showed it. The flick is now 80 px, about 1 px/ms.
  - It still ends nearer the height it began at, so the flick, not the distance, decides.
- **A tap right after a flick.** The test's flick lifts while it moves, which starts Chromium's fling. A tap during the fling only stops it, without a click, as `tests/gui/touch.ts` records. The flicks come last in the flow.
- **The click after a swipe.** The first version swallowed it, but a moved finger sends none, so the swallowing took the next real tap within 400 ms. It is removed.
- **`touch-shell-sheet.spec.ts`,** three times per touch project: 9 of 9.
- **`pnpm check`** passed: 3189 unit tests, with 1 skipped, and the performance tests.
- **After the review's fixes**, with the same HealthyData:
  - `pnpm check` passed: 3191 unit tests, with 1 skipped, and the performance tests;
  - `touch-shell-sheet.spec.ts`, three times per touch project: 9 of 9;
  - every touch shell flow: 94 passed and 5 skipped.

## Known limitations and follow-up work

- The sheet has two heights, not the plan's three. The full height is #229.
- A swipe on the sheet's body scrolls the body, as before. Only the head swipes the sheet.
- The flick and the fling were checked in Chromium's emulated touch only. Real phones, Safari's above all, were not checked.
