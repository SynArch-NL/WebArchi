# Commit summary: the review fixes of the demo stack

Refs #286.

## Scope

The fixes from the agent's own review (high effort) of the demo stack's first commit, `51720b0`. The review had nine findings, and each was weighed against the code before anything changed. Seven are fixed here, in whole or in part. Two stay, with the reasons below.

## Main changes

- **The reset fails before it removes anything** (`scripts/stack.mjs`). The steps of a start that fail most often used to run after OneDB's volume was removed: HealthyData's sync (`git fetch`), the check of its role files, and the image build. If GitHub was unreachable or a build failed, the public demo was left down and empty.
  - `up()` is split. `prepareStart()` checks the profile and the checkout, checks an existing volume's database roles, syncs HealthyData, and checks its role files. `up(prepared)` starts from that.
  - `resetDemo` prepares the start without the role check, because the volume goes anyway, and builds every image (`docker compose build`) while the demo still runs. Only then does it remove the containers and the volume, and it starts from the same preparation.
  - The preview's actions and production's actions still prepare as they did.
- **A new first password at every reset.** The reset used to keep `.cache/demo-admin-password`, so every reset brought the original first password back on a public stack. Anyone who had learned it could become the first admin again after a reset. The reset now writes a new first password into the same file once OneDB's volume is gone. The file and the first admin's forced change stay as they were.
- **One name for OneDB's volume.** `postgresDataVolume(stackName)` in `scripts/lib/healthydata-database.mjs` serves both `readMissingForRoles` and the reset. The reset inspects the volume first: it removes one that exists, and says so when there is none, instead of `docker volume rm --force`, which exits 0 for a missing volume and would have reported a removal while the data stayed.
- **The process tests cannot reach the machine's Docker** (`scripts/lib/demo-stack.test.mjs`). They run `scripts/stack.mjs demo …` with a `PATH` that holds only stand-ins for `docker` and `git`, which fail and say so, and every case checks that neither was called. Before, a regression in a guard would have let `reset --profile empty` go on to the real `docker compose down` and `docker volume rm` of whoever ran the tests. A new test pins the volume's name and its place in the compose file.
- **Less double work in the reset.** It prepares once and passes the preparation to the start, instead of choosing the profile and checking the checkout before `up()` and again inside it.
- **Documentation.**
  - `docs/testing.md` and `infra/docker/README.md`: the reset's new order and its new first password. The first admin after a reset signs in with the new password in `.cache/demo-admin-password`.
  - `docs/testing.md` and `scripts/lib/hosted-stacks.mjs`: a checkout of its own is now stated as a requirement, with the reason. On the production host neither stack takes a lock, so one checkout would let both sync `.cache/healthydata` and build from one working tree at once.
  - The ADR index row: the user asked for the stack and left the choice of what the reset keeps to the agent.

## Findings not fixed

- **A generator for the demo's compose file** instead of the hand-kept copy and its drift test. The demo's comments describe the demo (its reset, its profile, its place beside production), which a text transformation of production's comments would get wrong. `scripts/lib/demo-stack.test.mjs` fails on any difference in a value, and `AGENTS.md` asks for a change to production's file to be made in the demo's.
- **The names of the helpers that now serve the demo** (`productionSettings`, `previewMailEnv`, `scripts/lib/production.mjs`). Every caller in `scripts/stack.mjs` passes the stack. The defaults keep the existing callers and tests as they were, and the header comments name both stacks. A rename would grow the diff without changing behaviour.

## Archi

Nothing ported.

## Validation

- `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, and the unit tests of `scripts/lib` (456 tests).
- A stand-in `PATH` stops a reset that gets past the guards at `git status`, which shows the hardened tests' premise.
- A second test run of the demo stack at this commit, as in the first commit's summary: a session of the stack lock, HealthyData `main` at `f6071c6`, example values, `--allow-unmerged`.
  - `stack:demo:up` ended healthy. The first admin signed in with the first password, changed it, and created a model.
  - A reset without `.cache/demo-settings` synced HealthyData and then refused with exit 1. The stack and the model stayed.
  - `stack:demo:reset` synced HealthyData and built every image before it stopped the first container. It then removed OneDB's volume, wrote a new first password, matched the pinned root, and ended healthy (exit 0). The exported root was byte for byte the one before.
  - After the reset:
    - the earlier token answered `401`;
    - the changed password and the earlier first password answered `401 InvalidCredentials`;
    - the first admin, a new user, signed in with the new password from `.cache/demo-admin-password` and had to change it;
    - the demo model was back, the created model was gone, and the first admin was the one user.
  - `stack:demo:status` exited 0. The test run was removed by hand afterwards; the preview was untouched.
