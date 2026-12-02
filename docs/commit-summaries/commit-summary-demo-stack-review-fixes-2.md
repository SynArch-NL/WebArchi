# Commit summary: the second review fixes of the demo stack

Refs #286.

## Scope

The fixes from the agent's own review (high effort) of the first review fixes, `fc733c5`, which changed how the demo's reset behaves. That review had eight findings, each weighed against the code before anything changed. Six are fixed here. One stays, with the reason below, and one is a follow-up issue.

## Main changes

- **The reset's order in a module of its own**, `scripts/lib/demo-reset.mjs`, with a unit test (`scripts/lib/demo-reset.test.mjs`). `scripts/stack.mjs` gives the steps, and the module runs them in this order:
  1. what a start refuses without changing anything: the profile, the checkout, the settings, and the mail;
  2. HealthyData's sync and its role files;
  3. the build of every image;
  4. the check that the checkout is still the vetted commit;
  5. the containers' removal;
  6. OneDB's volume;
  7. the new first password;
  8. the start.

  The test checks that no failing step before the removal reaches `down`, and that a failed inspection or removal of the volume writes no new password and starts nothing.
- **The settings first.** The first fix synced `.cache/healthydata` before it refused a reset without `.cache/demo-settings`. The reset now refuses on the profile, the checkout, the settings, and the mail before the sync, as the first commit did.
- **The vetted commit after the build.** `prepareStart` records the revision it vetted. The reset checks after its build, before anything is removed, that the checkout is still that commit, and every start of the production stack or the demo compares with it after its own build. Before, a checkout switched to a clean commit outside `origin/main` during the reset's build would have passed.
- **A failed inspection is no absence.** `volumePresence` takes only Docker's "no such volume" for a missing volume. Any other failure of `docker volume inspect`, such as a daemon that does not answer, stops the reset before the removal. Before, such a failure would have led the reset to start on the old data and write a first password that matches no user.
- **One environment for the build and the removal of the containers**, instead of a second one read from the sync state.
- **The process tests see every call of the stand-ins.** The stand-ins for `docker` and `git` note each call in a file, which the test requires to be absent. Before, the test read their standard error only, which a caller that ignores it, such as `docker volume inspect`, never showed.
- **Documentation:** `docs/testing.md` names the check of the vetted commit and the stop on a failed inspection.

## Findings not fixed

- **The reset builds every image twice**: once before the removal, and again in the start's `up --build`. The second build is served from the build cache, and one start path for update and reset is simpler than a start without `--build` for the reset alone.
- **The preview's reset removes its volumes before the sync and the build.** This is the comparable path, outside this issue's scope. It is now [#288](https://github.com/SynArch-NL/WebArchi/issues/288).

## Archi

Nothing ported.

## Validation

- `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, and the unit tests of `scripts/lib` (465 tests).
- A third test run of the demo stack at this commit, as in the earlier summaries: a session of the stack lock, HealthyData `main` at `f6071c6`, example values, `--allow-unmerged`.
  - `stack:demo:reset` without a running demo or a volume served as the first start. It said that OneDB had no volume yet, wrote a first password, and ended healthy (exit 0).
  - The first admin signed in with that password, changed it, and created a model.
  - A second `stack:demo:reset` removed OneDB's volume, wrote a new first password, matched the pinned root, and ended healthy. The exported root was byte for byte the one before.
  - After it:
    - the earlier token, the changed password, and the earlier first password were refused;
    - the first admin, a new user, signed in with the new password from `.cache/demo-admin-password`;
    - the demo model was back, the created model was gone, and the first admin was the one user.
  - `stack:demo:status` exited 0. The test run was removed by hand afterwards; the preview was untouched.
