# Commit summary: CI on the self-hosted runner

## Scope

GitHub stopped starting jobs on GitHub-hosted runners for the organisation (billing; jobs failed after two seconds with "recent account payments have failed or your spending limit needs to be increased"). The user installed a self-hosted runner for this repository on the development server. Both CI jobs now run there. No application code changes.

## Changes

- `.github/workflows/ci.yml`:
  - `checks` and `integration-smoke`: `runs-on: [self-hosted, Linux, X64]`.
  - Playwright installs Chromium without `--with-deps`: that option installs system packages with `sudo`, which the runner cannot use; the server already has Chromium's libraries (the GUI tests run locally on it).
- `docs/testing.md` ("CI"): where the jobs run, that `integration-smoke` uses the smoke stack of a local run (same project name, ports and subnets; a local run and a CI run must not overlap, and after a CI run the stack is down), and a note that the minutes assessment dates from the hosted runners.
- `docs/development-agreements.md` §11 ("CI and contracts"): the runner, with the same pointer.

## Validation

- The workflow parses (`yaml.safe_load`); the run of this pull request is the test on the runner itself (result in the pull request). HealthyData: whatever `main` is at the run (`c4ecffd` at the time of writing).
- Not run locally: `pnpm check` (no code changed; the `checks` job of the pull request runs it on the runner).

## Known limitations

- The smoke stack is shared between local runs and CI. A CI run of its own (another project name, ports and subnets) would remove the overlap; that needs `scripts/stack.mjs` and the compose file to take those as parameters, and is left as a follow-up.
- The runner keeps its working directory between runs; `actions/checkout` cleans it. Nothing in the smoke stack writes into the checkout as root (the scripts are baked into images, HealthyData's SQL is mounted read-only), so the clean-up needs no extra step.
