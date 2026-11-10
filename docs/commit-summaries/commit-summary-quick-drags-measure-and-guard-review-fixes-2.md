# Commit summary: the fix of the second review on the quick-drag measurement

## Scope

The one finding of the second, independent review of pull request #104 (issue #67) on its head `4924c13`. Checked against the code before it was kept; not refuted; fixed here.

## The review and its outcome

**"The view shown again" was the read's arrival** (`tests/gui/measure/drag.spec.ts`, S1 and S5). `viewShownAfterUp` took the read's `responseEnd`, before the page parsed the answer, built the scene, and redrew the view, so it said less than the user sees, the more so on the view of 500 objects. The measurement now also times every change of the view's SVG (a `MutationObserver` from `instrument` to `collect`): `viewShownAfterUp` is the first change from the read's end on, the engine's redraw, whose paint follows within a frame; the read's arrival stays as `viewArrivedAfterUp`. `docs/testing.md` says so.

## Archi sources

None.

## Validation

On the `webarchi-smoke` stack, rebuilt from clean in one stack session and taken down afterwards, with HealthyData `main` `5cd8efb`: `pnpm measure:drag` passes its seven scenarios. The new number shows what the finding said: on the Layered View the read arrived 267 ms after the release and the redraw came 11 ms later; on the view of 500 objects the read arrived after 563 ms and the redraw 88 ms later (651 ms).

`pnpm lint`, `pnpm format:check`, and the typecheck of the GUI tests pass. The flows of `quick-edits.spec.ts` are unchanged.

## Limitations and follow-up

The redraw is seen through the SVG's changes; an explicit timing of the engine's update comes with workset D6 of the performance plan (#73).
