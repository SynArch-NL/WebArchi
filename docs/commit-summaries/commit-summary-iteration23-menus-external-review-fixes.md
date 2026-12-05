# Commit summary: the external review of the touch shell's menus (#200)

## Scope

This commit fixes the one finding of the external review of f342aba, the second workset of #200 (`commit-summary-iteration23-menus.md`).

## The finding

**P2: Show in Model brought the first marked row into sight, not the first object asked for** (`apps/web/src/touch/Browse.tsx`). The folder view shows the folder of the first object asked for. But when several objects share that folder, the row that scrolled into sight was whichever marked row came first in the folder's order. If another object stood before the first one asked for in a long folder, that one could stay out of sight.

**Fixed:** only the row of the first object asked for scrolls into sight. The other rows stay marked.

The finding held: it could not be refuted. The commit summary of the workset promised "brings the first into sight", which the code did not keep.

## Changes

- `apps/web/src/touch/Browse.tsx`: the row's scroll is limited to the first object asked for.
- `apps/web/test/touchMenus.test.tsx`: a new test opens the folder view with Customer, then Client, asked for. Customer comes after Client in their folder. The test checks that both rows are marked and that only Customer scrolls into sight. It fails without the fix.

## Validation

- **`pnpm check`** passed: 3123 unit tests, with 1 skipped, and the performance tests.
- **No new stack run.** The change only decides which marked row scrolls. The GUI flow of Show in Model asks for one object, whose row still scrolls into sight. The workset's stack run, with HealthyData at `origin/main` `59f43f9`, stands for the rest.

## Limitations and follow-up

None beyond those of the workset.
