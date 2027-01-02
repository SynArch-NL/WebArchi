# Commit summary: the development tools take ws and minimatch without their advisories (#691)

Closes #691.

## Scope

`pnpm audit` reported seven advisories for packages that only the development tools take: four (high) for `ws`, of the tests' browser `happy-dom`, and three (moderate) for `minimatch` with its `@isaacs/nonrecursive-glob-match`, of ESLint and typescript-eslint. `pnpm audit --prod` reported none. Dependabot proposed the update of `minimatch` (#690), which is closed for this one: a run of CI that it starts gets no secrets and cannot pass.

## Changes

Only `pnpm-lock.yaml`, by `pnpm update -r --depth Infinity` of the three packages:

- `ws` 8.23.0 → 8.23.4;
- `minimatch` 11.0.13 → 11.0.33;
- `@isaacs/nonrecursive-glob-match` 1.1.0 → 1.1.15;
- `brace-expansion` 5.0.13 → 5.1.6, which `minimatch` asks for.

No `package.json` changes, and no runtime dependency of the app-api or the web. Each package that takes them leaves room for the new version, so no override is needed.

## Archi

Nothing ported.

## Validation

- `pnpm audit`: no known vulnerabilities.
- `pnpm check`: 9,944 tests passed (4 skipped), and the 32 of the performance suite.
- Not run here: the smoke suite, which runs in the pull request's CI. Nothing that a stack runs changes; only the build of the web's image installs `ws`, with the other tools of the tests. So no Trilibre commit was used.

## Known limitations

None.
