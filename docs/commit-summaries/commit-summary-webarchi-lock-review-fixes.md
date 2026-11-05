# Commit summary: review fixes of the repository's own lock

## Scope

The fixes of the Claude review of pull request #54 (`ci/webarchi-lock`), review 5792145965: the full form, as the change is to CI, by the code review skill at high effort. That run had no verifying pass, so the agent tried to refute each of its ten findings itself first. Six are fixed, three are not, and one was settled by the user.

## Changes

1. **The local command can no longer create the lock** (finding 2): `flock` creates a missing file, and such a file, private to its owner, would stop CI. The command in `docs/testing.md` starts with `test -r`, and a missing file is reported.
2. **What the lock no longer does** (findings 3 and 4): the comment in `ci.yml` says the budgets assume a quiet machine, which this lock no longer ensures against other repositories, and `docs/testing.md` keeps the measurements of 2026-10-21 with their attribution: reads 2 to 2.7 times slower beside another smoke job, and the unit tests beside OneDB-Scheduler's. The evidence for `checks` keeping the lock is now only the load that it can exclude, a local session.
3. **The lock is proved held** (findings 5 and 6): `scripts/lib/ci-workflow.test.mjs` runs each job's lock step on a temporary file and shows the lock held after the step and free when its holder ends, the order of the steps (lock before the load, release after the stack is down), no `continue-on-error`, and the stop on a missing file, which stays missing, and on an unreadable one. Without `flock 9` two of these tests fail (checked). 17 tests.
4. **A read-only lock** (finding 10): the step checks `-r` and opens the file with `exec 9<`, as `flock` needs no more, so it can neither create nor truncate it, and it works on a file the server owns. The holder's redundant `9>&9` is gone, and `smoke-lock` in the step's `id` and the pid file is `repository-lock`.

## Not fixed

- **Finding 7, the local side is voluntary:** a script that takes the lock is a change of its own, worth making once `smoke.lock` is gone and the command has one lock.
- **Finding 8, the repository's lock first:** the order is the user's agreement for the transition; the wait is short-lived and no party takes the locks the other way round.
- **Finding 9, the step exists twice:** as before this change; a composite action is not needed for this move.

## Settled by the user

- **Finding 1, another user of the same ports:** `/etc/claude-code/CLAUDE.md` now has every smoke stack started under the lock of its repository, and the user expects HealthyData to get a lock file of its own. Nothing changes here; the thread is resolved.

## Validation

`pnpm exec vitest run --project scripts scripts/lib/ci-workflow.test.mjs`: 17 of 17. `pnpm exec eslint` and `pnpm exec prettier --check` on the changed files: clean. No local stack run and no HealthyData commit here: the server provided `/var/lib/ci-locks/webarchi.lock` after this workset, and CI's run of the ready pull request is the proof of the lock steps.
