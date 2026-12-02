# Commit summary: the third review fixes of the demo stack

Refs #286.

## Scope

The fixes from the agent's own review (medium effort) of the second review fixes, `6cc4853`, which changed the reset's order. That review had eight findings, each weighed against the code before anything changed. Seven are fixed here. One stays, with the reason below.

## Main changes

- **The reset starts from the images it built** (`scripts/stack.mjs`). Its start used to build the working tree again (`up --build`), after OneDB's volume was removed. A checkout changed after the check of the vetted commit would then have shipped, and only the check after the start would have noticed. The start after a reset now takes the images of its build step (`--no-build`, for the CA too), so the stack runs exactly what was built from the vetted commit. A failure in a second build can no longer leave the demo down either.
- **The checkout before any container changes.** Every start of the production stack or the demo compares the revision that `composeEnv` labels the images with against the commit that `prepareStart` vetted, before the first container changes. A checkout changed during HealthyData's sync is refused there, with "No container has been changed". The check after the build stays, as ADR-0018 has it.
- **`down` without a closure.** The reset's `down` takes the build's environment, or reads one from the sync state when there is none, instead of running Compose with an undefined environment.
- **A `docker` that cannot start is named** (`scripts/lib/demo-reset.mjs`). `volumePresence` reports the spawn error, such as `ENOENT`, instead of "exit code null", and never takes it for an absent volume.
- **The inspection's wiring is tested.** `inspectVolume` asks Docker with its standard error piped and read as UTF-8, and `scripts/lib/demo-reset.test.mjs` checks those options. The answer depends on that standard error.
- **The check step's description**: what a start refuses before it touches the stack or its data. A missing generated secret may be written then, as the preview's reset already does.
- **Documentation:** `docs/testing.md` says that the reset starts from the images it built before the removal.

## Findings not fixed

- **The reset checks the profile and the checkout twice**, in its first step and again in `prepareStart`. The checks are cheap, and they keep every refusal before HealthyData's sync while `prepareStart` stays the one start path of every stack.

## Archi

Nothing ported.

## Validation

- `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, and the unit tests of `scripts/lib` (467 tests).
- A fourth test run of the demo stack at this commit, as in the earlier summaries: a session of the stack lock, HealthyData `main` at `f6071c6`, example values, `--allow-unmerged`.
  - `stack:demo:reset` without a volume served as the first start and ended healthy.
  - The first admin signed in, changed the password, and created a model.
  - A second `stack:demo:reset` built every image before the removal and none after it. It removed OneDB's volume, wrote a new first password, matched the pinned root, and ended healthy. The exported root was byte for byte the one before.
  - After it:
    - the earlier token, the changed password, and the earlier first password were refused;
    - the first admin, a new user, signed in with the new password from `.cache/demo-admin-password`;
    - the demo model was back, the created model was gone, and the first admin was the one user.
  - A model created then was kept by `stack:demo:update`, which built with `--build` and ended healthy with this revision.
  - The test run was removed by hand afterwards; the preview was untouched.
