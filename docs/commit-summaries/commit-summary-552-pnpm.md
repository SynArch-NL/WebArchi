# Commit summary: pnpm 12.30.1

Closes #552.

## Scope

The version of pnpm that the repository pins moves from 12.9.1 to 12.30.1. It removes advisory [GHSA-jg5c-8mvg-5wph](https://github.com/advisories/GHSA-jg5c-8mvg-5wph) (critical: an install that resolves dependencies again can write files of a crafted dependency outside pnpm's store; fixed from 12.10.0), on which the daily run's audit has failed since 2026-12-23.

What the advisory means here: it needs `enable-global-virtual-store`, which is off by default and which nothing in the repository turns on, and it names the installs that resolve again. CI and the images install with `--frozen-lockfile`. The advisory says that pnpm turns the setting on for the install of its own pinned version, so the exposure was small, not absent.

## Main changes

- `package.json`: `packageManager` names `pnpm@12.30.1`, the release that the registry marks as the latest. 12.31.0 came out on the day of this change and is marked as the next one.
- `pnpm-lock.yaml`, by `pnpm install`: pnpm's own entries only (`packageManagerDependencies` and the binaries per platform, with two platforms more). No other package changes its version.
- `docs/adr/0002-pnpm-workspaces.md`: the version that it names.

## Archi

Nothing ported.

## Validation

- `pnpm audit:dependencies`: no advisory from moderate against a production dependency. The advisories of the development dependencies that it warns of (`js-yaml`, `cross-spawn`, `semver`, `domutils`) are on `main` too, and are not part of this change.
- `pnpm install --frozen-lockfile` with the new lockfile.
- `pnpm check`: generation, types, lint, format, dependency rules, unit tests (5,836 passed, 2 skipped) and performance tests (32), all passed.
- Not run locally: the smoke suite and the GUI tests, and the build of the images with the new version; the CI run of the pull request does both. No stack was run for this change, so no Trilibre commit was tested with; Trilibre `main` was at `0c7ab0c`.

## Known limitations and follow-up

- The audit job runs in the daily run and in a run started by hand, not in a pull request's run, so the pull request's CI does not show that the advisory is gone; the local run above does.
