# Commit summary: the second external review of the parallel GUI suite (#232)

## Scope

This commit fixes the one finding of the external review of d0fcfd2 (`commit-summary-gui-suite-speed-external-review-fixes.md`).

## The finding

**P2: the export flow's check of "nothing stored" was weaker.** The export flow of `exchange.spec.ts` compared every model's ID before and after its exports. To run in parallel, the build had replaced that with the demo model's last change. That would not see an export that stored a new model.

It held: it could not be refuted. A check by the models' names cannot stand in for it, because such a model would be named "Archisurance", as are the copies that the other workers import meanwhile.

**Fixed:** the flow keeps the comparison of every model's ID and runs alone, tagged `@alone`, in the project `desktop-alone-tests`, where no other worker imports.

The summary of the build (`commit-summary-gui-suite-speed.md`) said otherwise, so it changes where it was factually incorrect.

## Changes

- `tests/gui/specs/exchange.spec.ts`: the export flow tagged `@alone`, with the comparison of every model's ID as before #232.
- `docs/testing.md`: the flow among the tests that run alone.
- `docs/commit-summaries/commit-summary-gui-suite-speed.md`: its lines on this flow.

## Validation

- `exchange.spec.ts` on the smoke stack with `pnpm test:gui exchange`, with HealthyData at `origin/main` `f6071c6`:
  - the parallel part ran its two other flows, which passed;
  - the part that runs alone ran the export flow, which passed.

  The filter reaching both parts is the runner at work as `docs/testing.md` describes.
