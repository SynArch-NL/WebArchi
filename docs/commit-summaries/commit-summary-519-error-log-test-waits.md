# Commit summary: the test of the error log's filter waits for the killed awk (#519)

## Scope

The test "stays the reader of its pipe when its awk ends, starts awk anew, and ends with its input" in `scripts/lib/web-error-log.test.mjs` failed now and then under load, although the filter is correct. On 2026-12-13 it failed in a full local check: the line `/c` was missing from the filter's output.

The cause is a race in the test. It killed the filter's awk with `SIGKILL` and wrote `/c` to the pipe right after. `process.kill` only sends the signal, so on a loaded machine the awk could still read `/c` before the signal ended it, and then die without writing it. The script's header comment says that such a line is lost, so the filter behaves as documented.

## Changes

- The test now waits, after the kill, until the killed awk has ended before the reload writes `/c`. It reads the process's state in `/proc` until the process is gone or is a zombie, within 8 s. So only the new awk can read `/c`.
- What the test checks is unchanged. The filter `infra/docker/web-error-log.sh` and the other tests of the file are unchanged too.

## Validation

- `scripts/lib/web-error-log.test.mjs` passed 6 of 6 in three runs in a row.
- `pnpm check`: 5,777 unit tests passed and 2 skipped, and the scripts' 32 tests passed.
- No smoke run: nothing that a stack runs changed. HealthyData: no stack ran.

## Known limitations

None.
