# Commit summary: HealthyData authentication W1 to W3, a race in the probe's deadline test

## Scope

A test fix on branch `feat/healthydata-auth-clients` (pull request #25), found while fixing Codex's review: `apps/app-api/test/healthydata-client.test.ts`, "gives both calls of the probe one deadline, so it stays within the time of one call", timed out (5 s) in `pnpm check` and in CI whenever the machine was busy (2026-10-21: the CI checks job of #27 at 15:04 UTC, and a local `pnpm check` at 21:06 UTC while #25's CI ran on the same machine), and passed when run alone.

## Changes

- The test's fake `fetch` waited for the `abort` event of the call's signal. With the clock of the test, the second call of the probe gets 1 ms (`AbortSignal.timeout(1)`); when the machine is busy, that deadline passes before `openapi-fetch` has called the fake, the event has fired already, and the promise never settled. The fake now refuses a signal that has ended already, as a real `fetch` does, and listens once otherwise. The probe itself is unchanged: a real `fetch` checks `signal.aborted` at its start.

No Archi source was ported.

## Validation

- The test file five times in a row: 30/30 each time.
- `pnpm check` under the machine's smoke lock before this commit.
- No stack run: a test change only.

## Known limitations and follow-up

- `apps/web/test/importModel.test.tsx` failed once under the same load (`commit-summary-healthydata-auth-w4-review-fixes.md` on #27) and passed alone; not investigated further.
