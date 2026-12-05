# Commit summary: a preview whose kept install variant is lost stops instead of removing its demo model (#370)

## Scope

Issue #370, found while working #321 (pull request #364), in the milestone "Quality review 2026-12". The preview keeps its install variant (`empty` or `demo`) in `.cache/preview-install-profile`. When that file was lost, the next plain update installed the default `empty`, and the installation removes a stored demo model under `empty` (`docs/testing.md`, "Install variants"), with the edits made to it. The file was written only when a variant was asked for with `--profile`, so it was also legitimately absent on a preview that never chose one, and a missing file said nothing.

The branch is `fix/370-demo-model-kept-without-variant` from `main` at `640de46`.

## The finding, reproduced

A unit test in `scripts/lib/install-profile.test.mjs` keeps `demo`, removes the file, and lets the preview's OneDB volume be there: on `main`, `chooseProfile` returned `{ profile: 'empty', source: 'default' }`, which the update would have installed.

## Changes

- **`scripts/lib/install-profile.mjs`:** `chooseProfile` gives a preview without a kept profile (the file is missing, or names no known profile) its default only while the preview has no OneDB volume (`healthydata_postgres_data`, `postgresDataVolume`): at its first start, or after `destroy` or `reset`, which remove the volume before the next start. With that volume there, it throws a message that names the file and the volume, says that the default would remove a demo model, and gives the way out: name the variant once, `-- --profile demo` or `-- --profile empty`. The question goes to Docker through `inspectVolume` (`scripts/lib/demo-reset.mjs`), as #321's guard does, only in that case: a flag or a kept profile asks nothing, and the smoke stack, the production stack and the demo, whose variant is fixed, return before it.
- **`scripts/stack.mjs`:** `up` keeps the profile after every successful installation of the preview, the default of a first start too, where it kept a profile asked for with `--profile` only. Without that, a preview that never chose a variant would have stopped at every update once it had data. `keepProfile` still keeps nothing for the other stacks.
- **`scripts/lib/install-profile.test.mjs`:** the existing tests pass a stand-in for Docker; new tests for the lost file (missing and damaged) on a preview with data, for the way out by `--profile`, for the default kept at a first start, and that the fixed stacks ask Docker nothing. The suite is type-checked now and left `scripts/typecheck-pending.json`.
- **`scripts/lib/stack-command.test.mjs`** (the script run as a command, with a stand-in for Docker): `up` and `update` of a preview with OneDB's volume and without the kept file stop before any Compose call and write no file; with `--profile demo` they go on. The preview's files of the other cases now include the kept variant, as a preview that has started keeps one; without it those cases stopped at the variant before they reached the secret they test.
- **`scripts/lib/typecheck-scripts.test.mjs`:** the count of files that wait for their types is 50.
- **Documents:** `docs/testing.md` ("Install variants" and "What `.cache/` holds") and `docs/development-agreements.md` say that the preview keeps the variant it installed and that an update stops when the kept one is lost while the preview has its data.

Comparable places: the demo stack and production install a fixed profile and read no kept file (their tests already showed that a file written by hand counts for nothing); the smoke stack likewise. The demo's reset calls `chooseProfile` for the demo only. No other script reads the kept profile.

## Choices

- **Stop and ask, not keep the demo model silently.** The issue allows either. Keeping the demo model without a variant would need a third mode of the installation (`packages/semantic-install`), which neither installs nor removes the demo model; the stop follows #321's guard of the generated files (stop before anything changes, name the file and the way out), and the user's answer is kept, so it is asked once.
- **The volume decides, not the stored models.** Whether the preview holds a demo model could be asked of HealthyData, but that needs the running stack and a client before the start; OneDB's volume is what #321 uses for the same question, and a preview with data and no kept variant is asked once even when it holds no demo model.

## Validation

- `pnpm exec vitest run` of `install-profile`, `stack-command` and `typecheck-scripts`: 92 tests pass. Mutation: with the guard disabled (`if (false && volumePresence(volume) === 'present')`), the unit test of the lost file fails, and so do both new cases of `stack-command.test.mjs`.
- `pnpm typecheck:scripts`: no errors in the changed files; `scripts/lib/install-profile.test.mjs` left the pending list.
- `pnpm check`: see the pull request.
- No stack was started: the change touches the preview's start only, which is not run for this change (its data is treated conservatively), and the smoke stack, whose profile is fixed, takes the same path as before. No HealthyData commit was used.

## Known limitations and follow-up

- A preview that has data and never chose a variant has no file today, so its first update after this change stops once and asks for the variant (`-- --profile empty` for a preview that ran on the default). From then on the file is kept.
- A first start whose installation fails after OneDB's volume was made keeps no variant, so the next update asks for it as well.
- Keeping the default after a successful start (`scripts/stack.mjs`) is not covered by a test: the stand-in for Docker in `stack-command.test.mjs` fails every start before the installation.
