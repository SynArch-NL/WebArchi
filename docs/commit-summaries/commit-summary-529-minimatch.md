# Commit summary: minimatch 11.0.13

Closes #529.

## Scope

The update of `minimatch` from 11.0.9 to 11.0.13 in the lockfile, which removes advisory [GHSA-3924-r96c-gp9w](https://github.com/advisories/GHSA-3924-r96c-gp9w) (low: a prototype key bypasses the cache-key weighting of minimatch's shared matcher cache; fixed from 11.0.10). `minimatch` is a transitive dependency of the development tools only: `eslint` and `typescript-eslint` take it, within the ranges they declare. A Dependabot pull request (#528) proposed the same change; it was closed because a CI run that Dependabot starts gets no Actions secrets, so the smoke suite cannot check out HealthyData there.

## Main changes

- `pnpm-lock.yaml`, by `pnpm update -r minimatch`: `minimatch` 11.0.13 for its three dependents. No `package.json` changes.
- pnpm resolved the optional peer `supports-color` of `debug` again: it now takes the `supports-color` 7.2.0 that is already in the tree, and drops 10.2.2, which was in the lockfile only for that peer. This changes only whether `debug`'s output in development and test tools is coloured. The lockfile is identical to the one of #528.

## Archi

Nothing ported.

## Validation

- `pnpm install --frozen-lockfile` with the new lockfile.
- `pnpm audit`: no advisory for `minimatch`.
- `pnpm check`: generation, types, lint, format, dependency rules, unit and performance tests, all passed.
- Not run locally: the smoke suite and the GUI tests. The change touches only the lint tools' dependency tree and nothing that the stacks build or run; the CI run of the pull request runs the smoke suite against HealthyData `main`.

## Known limitations and follow-up

- `pnpm audit` also reports advisories for `js-yaml` and `cross-spawn`; they are outside this issue's scope.
