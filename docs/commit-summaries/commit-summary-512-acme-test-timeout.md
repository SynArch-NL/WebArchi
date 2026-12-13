# Commit summary: the ACME sidecar's tests wait as long as their own timeout allows (#512)

## Scope

The tests of the ACME sidecar in `scripts/lib/acme-sidecar.test.mjs` failed on a loaded CI runner although the code was correct. On 2026-12-13, "hands the propagation wait to lego as its provider's variable" failed in the run of pull request #503 with `TestTimeoutError: Test timed out in 5000ms`. Each test starts the sidecar's script and waits up to 10 s for it to reach a state (`waitFor`), but kept vitest's default timeout of 5 s. A slow start therefore failed the test at 5 s, before its own wait gave up.

## Changes

- `WAIT_MS` (10 s) is now `waitFor`'s default.
- `SIDECAR_TEST_MS`, three times `WAIT_MS`, is the timeout of the describe block of the sidecar's tests. A test waits for the sidecar at most twice ("stops cleanly on SIGTERM while it waits for the next attempt" waits twice). The third wait's length is the margin for the sidecar's stop. Both values are in one place, so they cannot drift apart again.
- What the tests check is unchanged, and so is the sidecar's script.

## Validation

- `scripts/lib/acme-sidecar.test.mjs`: 8 of 8 tests pass.
- `pnpm check`: 5,754 unit tests passed and 2 skipped, and the scripts' 32 tests passed.
- No smoke run: nothing a stack runs changed. HealthyData: no stack ran.

## Known limitations

A test that hangs now fails after 30 s instead of 5 s. A stuck sidecar is still caught, by `waitFor`'s own limit of 10 s.
