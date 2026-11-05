# Commit summary: the repository's own lock

## Scope

On 2026-11-05 the user decided on one lock per repository (decision B23 of the server's plan) and asked to move CI, the scripts, and `docs/testing.md` to `/var/lib/ci-locks/webarchi.lock`, to drop the fallback to `$HOME/.ci-locks`, and to decide whether the job `checks` still needs a lock. Branch `ci/webarchi-lock` from `main` at `e778074`.

## Changes

- **`.github/workflows/ci.yml`:** the lock steps of `checks` and `integration-smoke` take `/var/lib/ci-locks/webarchi.lock`. Without the file, or when it is not writable, the step fails with an error instead of falling back: a fallback in the runner's `$HOME` excludes nobody, and `exec 9>` on a missing path would create a file only its owner can use. The steps are named "the repository's lock".
- **The choice for `checks`: it keeps the lock.** It publishes no ports, so the ports are no reason. But `pnpm test:performance` has time budgets and `pnpm test` is as heavy as a smoke run, and a local smoke session on this repository is the one load beside them that this lock can exclude. The runner runs one job at a time, so the two jobs never wait for each other; the cost is that `checks` waits for a local session. The lock still covers the whole of the job's checks, as before.
- **`scripts/lib/ci-workflow.test.mjs`:** both jobs hold one lock step on `webarchi.lock`, the workflow names neither `smoke.lock` nor `.ci-locks`, and the step stops the job when the file is missing (run with bash on a missing path).
- **`docs/testing.md`, "CI":** the lock, the choice for `checks`, and the local command with both locks during the transition.
- **`docs/todo.md`:** the workset and the next step.
- **The scripts:** no script under `scripts/` names a lock (`git grep`), so nothing changes there; the stack scripts take no lock themselves, as before.

## Validation

- `pnpm exec vitest run --project scripts scripts/lib/ci-workflow.test.mjs`: 11 of 11. `pnpm exec prettier --check` and `pnpm exec eslint` on the changed files: clean.
- **Not run:** a local stack session and a smoke run in CI. `/var/lib/ci-locks/webarchi.lock` did not exist on 2026-11-05, and the user asked to report that and to use no lock of our own. No stack, app, or suite changes here; CI's run on this pull request needs the file, and it is the proof of the lock steps. No HealthyData commit applies until that run.

## Known limitations

- Until the server provides the file, every CI run of this branch fails at its first lock step, and merging it would stop CI for every pull request. It stays a draft until then.
- Runs of other repositories are no longer excluded by this lock. The failures of 2026-10-21 came from a run beside OneDB-Scheduler's smoke job, so the suites' budgets now rest on the machine's capacity; if they fail beside another repository's run, that is the place to look.
