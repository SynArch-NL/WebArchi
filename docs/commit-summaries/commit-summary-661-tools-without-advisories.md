# Commit summary: the development tools without a known advisory

Closes #661.

## Scope

`pnpm audit` reported 13 advisories (1 critical, 7 high, 5 moderate) in `cross-spawn`, `js-yaml`, `semver`, and `domutils`, all of them development dependencies. It reports none now. No `package.json` changes, and the versions of the production dependencies stay as they were.

## Main changes

- `pnpm-workspace.yaml` has four overrides more, each with its reason and when it can go:
  - `js-yaml`, `cross-spawn`, and `semver` where the packages of `@hey-api/openapi-ts` ask for one version exactly. 0.99.0, which is in use, is its newest release.
  - `htmlparser2` 12, whose `domutils` is 4.1.2. The HTML parsers of Comunica, under `shacl-engine`, ask for version 10, and the newest releases of them still do. Trilibre overrides it with the same range, so that the installer's tests keep its versions.
- `pnpm-lock.yaml`: these versions with what they bring, and by `pnpm update -r --depth 100 cross-spawn` also `cross-spawn` 7.1.2 for ESLint, whose range takes it.
  - `@rdfjs/data-model` 2.1.1 goes, as 2.1.2 was in the tree already. Trilibre has 2.1.2 alone too.
  - pnpm now writes down that `ajv-formats` has `ajv` as an optional peer. Both resolve to the same versions as before.
- `docs/technology-choices.md` names the override of `htmlparser2` beside the one of `rdf-validation`.

## Archi

Nothing ported.

## Validation

- `pnpm install --frozen-lockfile` with the new lockfile.
- `pnpm audit`: no known vulnerabilities, neither in production nor in development dependencies.
- `pnpm generate:check`: the generated clients are the same with the newer `js-yaml` and `semver`.
- `htmlparser2` 12 is an ES module only, and the parsers of Comunica load it with `require`, which Node 24 allows. The RDFa and the microdata parser each read a small HTML document into its triples with it, and Comunica's own HTML parser loads.
- The images of the app-api, the web, and the installer have none of `js-yaml`, `cross-spawn`, `htmlparser2`, and `domutils`; `semver` was 7.8.6 there already.
- `pnpm check` passed: 8,908 unit tests, 2 skipped, and the 32 of the performance suite.
- Not run locally: the smoke suite and the GUI tests; the CI run of the pull request runs them against Trilibre `main`, at the time of this commit `fd524bf`.

## Known limitations

- An override stays until it is removed by hand. `pnpm why -r --json <package>` shows what each package asks for, in the field `requires`.
