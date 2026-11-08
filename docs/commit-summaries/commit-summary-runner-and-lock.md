# Commit summary: the runner and the stack lock come from variables

## Scope

An environment change: the workflow's runner and the folder of the stack lock are no longer written into the repository, and every path that starts or reaches a stack checks that the lock is held.

## Changes

- `.github/workflows/ci.yml`: `runs-on` reads `CI_RUNS_ON` (one runner label); without it the jobs stay on the repository's own runner. The lock step calls `scripts/stack-lock.sh --ci`.
- `scripts/stack-lock.sh`, `pnpm stack:session`: the lock in the folder that `STACK_LOCK_DIR` names, `none` for no lock, and a stop without a value unless the runner is GitHub-hosted.
- `scripts/lib/stack-lock.mjs`, `require-stack-lock.mjs`: the check, in `stack.mjs` (`up`, `update`, `reset`), the smoke suite, the GUI setup, the `measure:*` scripts and the two scripts that write to the smoke stack.
- `docs/testing.md`, `docs/development-agreements.md`, `docs/healthydata-authentication-plan.md`, `README.md`, `AGENTS.md`: no machine, account, runner name or lock path; the session command.

## Validation

- `vitest run scripts/lib/ci-workflow.test.mjs scripts/lib/stack-lock.test.mjs`, typecheck and eslint on the changed files. The smoke suite runs in this pull request's own CI.
- Independent review, then a second agent that tried to refute each finding. Outcome: the check on two more paths, the session in the instructions, `--ci` stops before it takes the lock, tests on the wiring, and two sentences in `docs/testing.md`.

## Known limitations and follow-up

- The check is a threshold, not a boundary: `STACK_LOCK_DIR=none` passes it.
