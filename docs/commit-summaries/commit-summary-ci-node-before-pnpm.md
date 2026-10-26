# Commit summary: Node on PATH before pnpm/action-setup

## Scope

Since the self-hosted runner runs as its own account (`ghrunner`, 2026-10-25), the `checks` job failed in `pnpm/action-setup`: its self-installer runs `npm ci` with the `npm` on `PATH`, falling back to the directory of the runner's bundled Node, whose `npm` cannot run (`Cannot find module '../lib/cli.js'`). As the server's user the runner had Node and npm from mise on its `PATH`; the new account has none.

## Changes

- `.github/workflows/ci.yml`, jobs `checks` and `integration-smoke`: an `actions/setup-node` step (the `.nvmrc` version, no cache) before `pnpm/action-setup`, so Node and npm are on `PATH` when pnpm is installed. The existing `setup-node` step with `cache: pnpm` stays after it, because the store cache needs pnpm.

## Validation

- The workflow of this pull request on the runner as `ghrunner`.
