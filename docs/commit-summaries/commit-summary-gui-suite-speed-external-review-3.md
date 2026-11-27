# Commit summary: the third external review of the parallel GUI suite (#232)

## Scope

This commit fixes the one finding of the external review of 6b1cde3 (`commit-summary-gui-suite-speed-external-review-2.md`). It also corrects a reason that the build gave for the specs that run alone.

## The finding

**P2: the touch flows' exports on the tablet and the PC no longer went back into HealthyData.** The build kept that import in the projects `desktop` and `touch-phone` only, as if the tablet and the PC made the phone's edits again. Many touch flows edit differently per device, though:
- `touch-shell-edits.spec.ts` has a flow on the PC alone, which adds Client to a view with the mouse;
- `touch-shell-model.spec.ts` has a folder drag that the phone skips;
- the layouts below and from 1024 px take other steps.

Their exports never took that way, which AGENTS.md does not allow ("without reducing their function or coverage").

It held: it could not be refuted.

**Fixed:** `exportPassesTheChecker` imports the export once more in every project, as before #232. The check in the test stays before it, and names Archi's problems at once. `ROUND_TRIP` is gone.

## The registry, corrected

The build's comment, `docs/testing.md`, and its commit summary said that every import's owner grant writes the access registry too. It does not. The owner grant of a new model travels in the model's own batch, outside the registry (`apps/app-api/src/access/grants.ts`). The registry is written by the writes of users and grants alone:
- creating, changing, and deleting users;
- verifying an address;
- passwords and sessions;
- giving, changing, and taking grants.

So the user flows' conflicts came from each other: `touch-shell-account` on three devices, `access`, `admin-users`, `read-only`, and `live-updates`. The flows that write users still run alone, now with the right reason. The build's summary changes where it was factually incorrect.

## Another flow under load

In the run that measured this, the touch flow of `touch-shell-edits.spec.ts` on the PC tapped Undo before the move was on the stack, beside the parallel workers. That tap undid the rename before it. The flow now taps "Undo Move/Resize" by its label, once the move is there.

## Changes

- `tests/gui/support.ts`: the import of the export in every project.
- `tests/gui/playwright.config.ts`, `docs/testing.md`, `docs/commit-summaries/commit-summary-gui-suite-speed.md`: the registry's writes.
- `tests/gui/specs/touch-shell-edits.spec.ts`: Undo by the move's label.
- `docs/testing.md`: the export check and the measured times.

## Validation

- **The full GUI suite** on the smoke stack (`pnpm test:gui`), with HealthyData at `origin/main` `f6071c6`, three times in a row: 231 passed and 5 skipped each time (197 in the parallel part and 34 alone).
- **The times:** 1274, 1126, and 1353 s (21.2, 18.8, and 22.6 minutes), against 28.5 minutes with one worker. The import in every project costs about 3 minutes of the gain that the build had measured.
