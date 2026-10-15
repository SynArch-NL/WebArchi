# The restore of a large delete, iteration 12

The mutation measurements of iteration 12 found the restore of a large delete slower than in iteration 11 ([iteration12-mutations.md](iteration12-mutations.md)). On Archisurance it took 1.24 s and 1.53 s, against 0.89 s; on the large model 1.38 s and 1.67 s, against 1.11 s. The restore is the inverse of a delete of the element with the most relationships. Two causes were open:

- the read that the restore gained in workset 3, of the stored connections that end at the targets of the restored connections, which decide their places there;
- the load of the machine.

This note measures the restore alone to tell them apart.

**Result:** the read is not the cause. Measured in turn on the same machine, iteration 11 and iteration 12 restore equally fast, and the read takes about 18 ms beside the other reads of the restore. The machine itself was slower: on it, iteration 11 now takes 1.81 s to 2.21 s for the restore that took 0.89 s on 2026-10-14. Nothing is changed in the code.

## Setup

- **The script:** `tests/integration/measure-restore.mjs` (`pnpm measure:restore`, added for this measurement).
  - It imports a copy of Archisurance, never the demo model.
  - It deletes the element with the most relationships, Archisurance's 17, with its relationships and every component that shows them, and restores it from the delete's inverse, thirty times one after the other.
  - For the delete and the restore it gives the duration of the request, the time in which a HealthyData call was open, and the number of calls (`Server-Timing`). It keeps every single duration as well.
- **The builds:**
  - **iteration 11:** `main` at `fef021e`, in a separate worktree without a branch, which was removed afterwards;
  - **iteration 12:** `iteration12` at `4123847`, with this script not yet committed, so the app-api reports `4123847-dirty`. Its code is that of `4123847`.

  Both run with HealthyData `main` `a7c0f3a`.
- **Each run** starts from a smoke stack made clean and built from that checkout (`node scripts/stack.mjs test down`, then `up`). The exception is B2, which ran on the stack of B1 once it was quiet. Builds alternate from A1 on, so that a change of the machine shows in both.
- **The machine:** the development machine. Docker ran the preview of WebArchi and the preview and smoke stacks of another project beside it. 4.6 of 31.4 GB of memory were free, and the host's processor was idle between the runs.
- **Run:** 2026-10-15, from 05:20 to 06:05 UTC.

## Results

The restore and the delete of Archisurance's element with 17 relationships, thirty times per run. A is iteration 11, B is iteration 12; the time is when Archisurance was imported.

| Run | Build | Time (UTC) | Import | Delete | Restore | p95 | HealthyData | Calls |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| B1 | iteration 12 | 05:21 | 10.1 s | 1.06 s | 2.41 s | 4.68 s | 2.37 s | 34 |
| B2 | iteration 12 | 05:28 | 11.6 s | 1.02 s | 2.67 s | 3.93 s | 2.62 s | 34 |
| A1 | iteration 11 | 05:32 | 5.0 s | 0.80 s | 1.81 s | 2.14 s | 1.78 s | 33 |
| B3 | iteration 12 | 05:35 | 5.1 s | 0.88 s | 1.91 s | 2.82 s | 1.88 s | 34 |
| A2 | iteration 11 | 05:38 | 4.8 s | 0.81 s | 1.86 s | 2.07 s | 1.83 s | 33 |
| B4 | iteration 12 | 05:42 | 4.8 s | 0.79 s | 1.88 s | 4.43 s | 1.85 s | 34 |
| A3 | iteration 11 | 05:47 | 5.6 s | 0.96 s | 2.15 s | 2.53 s | 2.11 s | 33 |
| B5 | iteration 12 | 05:56 | 7.0 s | 0.97 s | 2.19 s | 2.77 s | 2.14 s | 34 |
| A4 | iteration 11 | 06:00 | 6.1 s | 0.98 s | 2.21 s | 3.23 s | 2.18 s | 33 |
| B6 | iteration 12 | 06:03 | 5.9 s | 0.95 s | 2.18 s | 3.60 s | 2.14 s | 34 |

Delete, Restore, and HealthyData are medians; p95 is the 95th percentile of the restore. Calls is the median number of HealthyData calls of the restore.

**In turn (A1 to B6),** the medians of the restore do not differ between the builds beyond what each varies by itself:

- iteration 11: 1.81, 1.86, 2.15, and 2.21 s;
- iteration 12: 1.91, 1.88, 2.19, and 2.18 s.

Consecutive runs differ by 0.02 to 0.27 s. The largest step goes from iteration 12 to iteration 11 (B4 to A3), so iteration 11 was the slower one there. Both builds grow slower together over the half hour, by 0.3 to 0.4 s. The delete, which iteration 12 did not change, varies alike (0.79 to 0.98 s).

**The tail:** the 95th percentile was higher for iteration 12 in its first runs. The individual durations of the last three runs show that the tail belongs to the machine. In the thirty restores of each run:

| Run | Build | Above 2.5 s | Above 3 s | Slowest |
| --- | --- | ---: | ---: | --- |
| B5 | iteration 12 | 2 | 0 | 2.32, 2.77, and 2.90 s |
| A4 | iteration 11 | 8 | 3 | 3.03, 3.23, and 6.00 s |
| B6 | iteration 12 | 5 | 4 | 3.41, 3.60, and 4.12 s; two of them in the first two runs after the import |

**B1 and B2** ran while the machine was slower still: the import took twice as long, and so did everything after it. Right after B1 the smoke database stayed busy for a minute: the large import that B1 also tried was refused with 503, and its work went on.

**The read itself:** the connections that end at the stored targets of the restored connections. It was timed directly against the smoke HealthyData (`POST /triples/subjects/search`), with the pattern that the restore of this element sends: 4 stored targets, at which 6 connections end. Thirty times: 18.4 ms at the median, 34.3 ms at the 95th percentile, 208 ms once. It runs at the same time as the other reads of the restore, which together take about 1.8 s of HealthyData time. One call more is all that the counts show (34 against 33).

**The large model** could not be imported on either build during these runs. The import of its 197,051 triples was refused with 503 `StorageUnavailable` once the app-api's write to HealthyData timed out; that morning it had taken 94 s and 100 s. Its restore was therefore not measured again. The read takes the same pattern there, for the targets of the restored connections, and does not grow with the model.

## Consequences

- **The read stays.** It places a restored connection at its target without taking another connection's place, which the view read refused before workset 3. It costs a fraction of the restore.
- **The comparison of iteration 12 with iteration 11** in [iteration12-mutations.md](iteration12-mutations.md) shows the state of the machine, not a slower restore; that document now says so. The restore of a large delete stays above the budget, as accepted on 2026-10-12.
- **Durations measured on different days** on this machine cannot be compared as they stand. A comparison between builds alternates them on the same machine, as this note does. `pnpm measure:restore` does that for the restore. A worktree of the other build is needed for the stack to be built from.
