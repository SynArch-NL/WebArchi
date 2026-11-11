# Commit summary: an edit has budgets in the development agreements

## Scope

Issue #70 of the performance plan (its workset A4, decision 3), on the branch `docs/70-edit-budgets` from `main` at `d24c699`. The budgets of an edit in section 9 of the development agreements, with their times set from the numbers of issues #67 and #68 and the host they hold on. Documentation only.

## Changes

- **`docs/development-agreements.md`, section 9:** a budget block for an edit under the performance budgets. Two rules hold at once: no change on the screen after a release other than the user's own (met since issue #69), and at most one read after a plain move (held to from phase C, issue #71; 7 reads with 55 HealthyData calls beside the write's 6 measured before it). Two times, holding on the host of the measurements, on which the preview runs as well: the screen settled within 0.5 s of the release for a view of Archisurance on the smoke stack (measured 0.28 s shown and 0.27 s read on the smoke stack, 0.25 s in the median and 0.41 s at the 90th percentile on the preview from the write's start to the view's read; the time is set for a view of Archisurance, so the view of 500 objects at 0.65 s gets its own with phase D; the first write of a session does not meet it today, 1.04 s on the preview, and issue #112 finds the cause), and a pointer move within 4 ms at the 95th percentile in the view of 500 objects (11.4 ms measured; held to from phases D and E). The block says that `pnpm measure:drag` measures them and reports without failing, that the flows of `quick-edits.spec.ts` guard the first rule, and that the other three get a guard with the phase that meets each.
- **`docs/performance-plan.md`:** the A4 row says the workset is done with this issue, and the finding of section 3 that no budget covered an edit points to the budgets.

## Archi sources

None.

## Validation

- The numbers are those of `docs/measurements/performance-drag.md` (2026-11-10, HealthyData `main` `5cd8efb`) and `docs/measurements/performance-preview-baseline.md` (2026-11-11); no new measurement was taken.
- `pnpm format:check` on the changed files passes. Documentation only: no check that runs code is affected, and no preview rollout is needed.

## Limitations and follow-up

- The two times are set on one host, as decision 3 asks; a measurement on another host records its own numbers against them.
- The pointer-move time is not met today and is the acceptance of phases D and E; the one-read rule is the acceptance of phase C (issue #71).
