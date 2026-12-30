# Commit summary: the lint has room below its memory limit (#671)

Closes #671.

## Scope

`pnpm lint` read the types of the whole workspace in one process of ESLint, which held 3.8 GiB of the 4.2 GiB that Node gave it, so that an unrelated change could end it with "JavaScript heap out of memory". It now lints in four parts, one after another, each in a process of its own. The rules and the files are the same, and it takes about as long.

## Main changes

- **`scripts/lint.mjs`** is what `pnpm lint` runs: ESLint once per part. A part that fails does not stop the next, so one run shows every problem, and an option (`--fix`, `--prune-suppressions`) goes to every part. A part that a signal ends counts as failed.
- **`scripts/lib/lint-parts.mjs`** has the parts: `apps/web`, the rest of `apps`, `packages`, and the rest of the repository. Each leaves out the folders before it, so a new file or folder falls in a part by itself.
- **`docs/testing.md`** says so below the test layers, and names `pnpm lint --prune-suppressions`, as does the comment in `scripts/lib/lint-listing.test.mjs`.

`eslint.config.mjs`, `eslint-suppressions.json`, and the workflow are unchanged: CI runs `pnpm lint`.

## Why this way

Measured with Node 24.22, whose limit was 4,288 MiB, on a machine that other work also used, so the times on the clock vary. "Kept" is the most that a process still held after a full garbage collection.

| The lint | Runs | Kept by a process | Resident memory | Processor time | Clock |
| --- | --- | --- | --- | --- | --- |
| one process, as it was | 3 | 3,904–3,926 MiB | 4.2 GiB | 189–229 s | 1:50–2:13 |
| one process, `--max-old-space-size=6144` | 1 | 3,881 MiB | 4.8 GiB | 204 s | 2:40 |
| ESLint's `--concurrency 4` | 1 | 2,141 MiB | 10.9 GiB | 343 s | 1:20 |
| three parts, `packages` with the rest | 1 | 1,871 MiB | 2.8 GiB | 174 s | 2:04 |
| four parts at once | 1 | not measured | at most 7.5 GiB together | 230 s | 1:17 |
| **four parts, one after another** | 3 | 1,407 MiB | 2.1–2.8 GiB | 142–210 s | 1:34–2:46 |

- **A higher limit** takes one line, but the lint goes on growing in one process, and it needs that memory of every machine; the repository does not say what CI's machine has.
- **Parts at the same time**, by the script or by ESLint, are faster on the clock and take 7.5 and 10.9 GiB of the machine's memory; `--prune-suppressions` would also write one file from several processes.
- **Three parts** ran out of memory at a limit of 1,728 MiB, where four pass.
- **Fewer files with typed rules** would not be the same rules on the same files. Not measured.

## Tests

`scripts/lib/lint-parts.test.mjs` holds that `pnpm lint` runs the parts, which parts there are, and that every file that ESLint reads is linted once. It fails without the last part, when a part does not leave out the folders before it, and with `eslint .` back in `package.json`.

## Validation

- **Room:** the four parts pass with the limit lowered from 4,288 to 1,728 MiB, so at least 2,560 MiB is to spare.
- **The same files:** `eslint .` reads 1,256 files, and the parts read the same 1,256, each once (385, 269, 324, and 278).
- **The same rules:** the effective configuration of each of these files is equal, and so are its messages, with the 314 suppressed ones.
- **It still fails:** with a promise that nothing awaits in the web app and in a script, and three counts of `eslint-suppressions.json` raised in three parts, one run reports all five.
- **Pruning:** `pnpm lint --prune-suppressions` and `pnpm exec eslint . --prune-suppressions` each restore the three raised counts.
- **`pnpm check`:** passes: 476 test files with 9,816 tests passed and 4 skipped, and the 32 performance tests.
- **Not run:** the smoke suite and the GUI suite, as only a script of the checks, its test, and a document change. No stack ran, so no Trilibre commit was used.

## Known limitations and follow-up

- `pnpm exec eslint . --prune-suppressions`, which `AGENTS.md` names, works, but still reads everything in one process and has no more room than before. `pnpm lint --prune-suppressions` does the same with the room (issue #688).
- The web app is the largest part. It passes with 1,728 MiB and keeps growing; a folder more in the list divides it when that is needed.
