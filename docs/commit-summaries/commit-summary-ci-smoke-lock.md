# Commit summary: one smoke stack at a time on the CI machine

## Scope

The self-hosted runners of WebArchi, OneDB-Scheduler and HealthyData share one development server with four cores. When WebArchi's and OneDB-Scheduler's smoke jobs ran at the same time (load 5 to 10), OneDB-Scheduler's reads were 2 to 2.7 times slower and its preview-baseline regression failed its 10-second read budget; alone on a quiet machine the same job passed with 5.9 s as its slowest read (OneDB-Scheduler pull request #47, 2026-10-21). The user chose to run the smoke jobs of the repositories one at a time rather than to relax the budgets. No application code changes.

## Changes

- `.github/workflows/ci.yml`, job `integration-smoke`: before "Start smoke stack", a step waits for the machine-wide lock `$HOME/.ci-locks/smoke.lock` (`flock`) and hands it to a background process; after "Stop smoke stack", an `always()` step ends that process. The runner ends orphan processes at the end of a job, so a cancelled or failed job does not keep the lock. The same lock is in OneDB-Scheduler's smoke job; the dependency installation before it still runs in parallel.
- `.github/workflows/ci.yml`, job `checks`: the same lock around the generator check, typecheck, lint, formatting, architecture rules, unit tests and build. The first run of this pull request held the lock on the smoke jobs only: WebArchi's unit tests (about 18 minutes on a loaded machine) ran beside OneDB-Scheduler's smoke job, a read of that job timed out after its 10 s budget, and one WebArchi unit test exceeded its 5 s timeout. The heavy work of both repositories now runs one at a time.
- `docs/testing.md` ("CI"): the lock, why, and how a local run can take it.

## Validation

- The lock mechanism tested by hand: a holder started by one shell keeps the lock after that shell exits, a second acquirer waits and gets it once the holder is ended, and the lock is free after the second release.
- The workflow parses; `prettier --check` of the workflow and `docs/testing.md`. The run of this pull request is the test on the runner (the step log shows when the lock was acquired). HealthyData `main` `988a33b`.
- Not run locally: `pnpm check` (no code changed).

## Known limitations

- A local smoke run does not take the lock unless it is started with `flock`; local runs and CI can still overlap, as before.
- HealthyData's short TLS smoke job does not take the lock.

## Codex review fixes

- `Stop smoke stack` runs only when this job acquired the lock (`steps.smoke-lock.outcome == 'success'`): a job that failed before the lock step (checkout, installation) would otherwise run `stack.mjs test down` and remove the `webarchi-smoke` stack of a local session holding the lock. A failure after the lock was acquired, including during `Start smoke stack`, still takes the stack down.
- `docs/testing.md`: the local example holds the lock for the whole session (start, suites, teardown on exit); the earlier example released it as soon as `pnpm stack:test:up` returned.
