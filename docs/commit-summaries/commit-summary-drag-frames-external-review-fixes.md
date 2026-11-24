# Commit summary: the external review of one update per frame during a drag (#74)

## Scope

The fix for the external reviewer's review of `67c26e7` on pull request #190 (#74): one finding, P2.

## Finding and change

**The moves that wait for their frame were not handled before a wheel zoom.** d3's zoom takes a wheel at once, so a move made before the wheel was handled after it, at the new view. The finding was weighed first:
- during a drag of an object, the pointer is where the move left it, so the object followed the pointer at the new view, which is right;
- during a finger's pan, the later move set the pan's scale again, as the next move of a pan did before E1.

It still stands, as the rule of E1 is that every other event handles the waiting moves first. The host now takes a wheel on its way down to the SVG element, where d3 takes it, and handles the waiting moves first, at the view they were made in (`packages/diagram/src/dom.ts`). The comment of E1 names the wheel.

## Tests

New test in `packages/diagram/test/frames.test.ts`: "handles the waiting moves before a wheel zooms, at the view they were made in". The wheel goes to the host, as d3's own handling needs SVG geometry that happy-dom does not have.

## Validation

- `pnpm check`: green (263 test files, 3,074 tests passed and 1 skipped; the 20 performance tests).
- The smoke stack with HealthyData at `origin/main` `b9b68fa` (`pnpm healthydata:check`): `pnpm smoke:integration` 151 of 151 steps, and `pnpm test:gui` 150 passed and 4 skipped (the switch between the shells and the mouse in the touch shell run on the PC only), the zooms by the wheel among them.
