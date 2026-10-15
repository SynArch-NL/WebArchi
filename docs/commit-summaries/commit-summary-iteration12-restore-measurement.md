# Commit summary: iteration 12, restore measurement

## Scope

The follow-up of the mutation measurements of iteration 12: the restore of a large delete was slower than in iteration 11 (1.24 s and 1.53 s on Archisurance against 0.89 s, `docs/measurements/iteration12-mutations.md`). Two causes were open: the read that the restore gained in workset 3, or the load of the machine. The user asked for the restore to be measured on its own, here on the branch of pull request [#16](https://github.com/SynArch-NL/WebArchi/pull/16).

**Result:** the read is not the cause. Measured in turn on the same machine, iteration 11 (`main` at `fef021e`) and iteration 12 restore equally fast. The read takes about 18 ms, beside the other reads of the restore. The machine had grown slower: on it, iteration 11 itself now takes 1.81 s to 2.21 s for that restore. Nothing changes in the code.

## Main changes

- **`tests/integration/measure-restore.mjs`** (`pnpm measure:restore`): the restore of a large delete on its own.
  - It deletes the element of Archisurance with the most relationships and restores it, thirty times one after the other, on an imported copy.
  - For each it records the duration, the HealthyData time, the calls, and every single duration.
  - With `WEBARCHI_RESTORE_LARGE=1` it also takes the large model, and `WEBARCHI_RESTORE_LABEL` names the result file.
- **`docs/measurements/iteration12-restore.md`:** the measurement.
  - Ten runs from 05:20 to 06:05 UTC, alternating from A1 on between iteration 11, built from a worktree without a branch that was removed afterwards, and iteration 12. Each run is on a clean smoke stack, except B2.
  - The individual durations of the last three runs, which show that the tail of the restore belongs to the machine.
  - The read timed directly against HealthyData with the restore's own pattern: 18.4 ms at the median, 34.3 ms at the 95th percentile.
  - The consequences.
- **`docs/measurements/iteration12-mutations.md`** and **the development plan's result of iteration 12:** the slower restore is the machine's, with a link to the measurement.
- **`docs/testing.md`:** the new script, and why a comparison of builds alternates them.
- **`docs/todo.md`:** the follow-up done.

## Validation

- **Measurements:** ten runs of `measure-restore.mjs` on the smoke stack with HealthyData `main` `a7c0f3a`, and thirty timed reads against its HealthyData; the results are in the measurement document.
- **Not measured:** the large model. Its import was refused with 503 `StorageUnavailable` on both builds, as the app-api's write to HealthyData timed out on the slower machine; that morning it had taken 94 s and 100 s.
- **Smoke stack:** built again from `iteration12` at the end, so that it runs this branch.
- **Checks:** `pnpm check` passed in full: `pnpm test` (1522 tests in 126 files), `pnpm test:performance` (6 tests), and the generators, typecheck, lint, format, and dependency rules.
- **GUI and smoke tests:** not affected; no code of the app-api or the web changed.
- **Preview:** not rolled out; only a measurement script and documentation changed.

## Known limitations and follow-up

- **The large model was not measured again,** because it could not be imported on the slower machine. The read does not grow with the model: it asks for the connections at the targets of the restored connections.
- **The machine slows down over a day of runs,** at least today. Measurements on different days or hours cannot be compared as they stand.
