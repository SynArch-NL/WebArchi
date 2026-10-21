# Commit summary: one smoke stack at a time on the CI machine

## Scope

The self-hosted runners of WebArchi, OneDB-Scheduler and HealthyData share one development server with four cores. When WebArchi's and OneDB-Scheduler's smoke jobs ran at the same time (load 5 to 10), OneDB-Scheduler's reads were 2 to 2.7 times slower and its preview-baseline regression failed its 10-second read budget; alone on a quiet machine the same job passed with 5.9 s as its slowest read (OneDB-Scheduler pull request #47, 2026-10-21). The user chose to run the smoke jobs of the repositories one at a time rather than to relax the budgets. No application code changes.

## Changes

- `.github/workflows/ci.yml`, job `integration-smoke`: before "Start smoke stack", a step waits for the machine-wide lock `$HOME/.ci-locks/smoke.lock` (`flock`) and hands it to a background process; after "Stop smoke stack", an `always()` step ends that process. The runner ends orphan processes at the end of a job, so a cancelled or failed job does not keep the lock. The same lock is in OneDB-Scheduler's smoke job; the dependency installation before it still runs in parallel.
- `docs/testing.md` ("CI"): the lock, why, and how a local run can take it.

## Validation

- The lock mechanism tested by hand: a holder started by one shell keeps the lock after that shell exits, a second acquirer waits and gets it once the holder is ended, and the lock is free after the second release.
- The workflow parses; `prettier --check` of the workflow and `docs/testing.md`. The run of this pull request is the test on the runner (the step log shows when the lock was acquired). HealthyData `main` `988a33b`.
- Not run locally: `pnpm check` (no code changed).

## Known limitations

- A local smoke run does not take the lock unless it is started with `flock`; local runs and CI can still overlap, as before.
- HealthyData's short TLS smoke job does not take the lock.
