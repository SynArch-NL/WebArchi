# Commit summary: dependencies on the newest minor and patch versions inside their ranges

Closes #156.

## Scope

`pnpm outdated -r` listed about 35 dependencies with a newer minor or patch version inside the range of their `package.json`. This workset moves all of them, adapts what the new versions require, and brings the SHACL test engine back to the versions of HealthyData `main`.

## Changes

- **`pnpm update -r` without `--latest`:** every dependency moved to the newest version inside its range, and pnpm raised the floor of each range to that version. The main ones:
  - the web: react and react-dom 19.3.1, `@tanstack/react-query` 5.108, `@tanstack/react-virtual` 3.14.26, `@headless-tree/*` 1.8, dockview-react 8.9, i18next 26.7 and react-i18next 17.1;
  - the app-api: `@fastify/*`, typebox 1.4, nodemailer 10.6, openid-client 6.9, elkjs 0.12.1;
  - the tooling: vitest 5.1, prettier 3.10, dependency-cruiser 18.8, eslint-plugin-react-hooks 7.1, `@vitejs/plugin-react` 6.3, msw 3.0.7, TypeScript 6.0.3, `@types/node` 24.19.

  The lockfile changed through these packages and their dependencies; the move of the SHACL engine below also moved its Comunica dependencies from 4.5 to 5.4, as HealthyData has them. Prettier 3.10 and the lint plugins found nothing to change.
- **vitest 5.1 and `maxWorkers`.** The run stopped: "Projects "@webarchi/web" and "scripts" have different 'maxWorkers' but same 'sequence.groupOrder'". The cause:
  - `maxWorkers: '50%'` in `vitest.config.mjs` only ever reached the inline project `scripts`.
  - The projects of `apps/*` and `packages/*` got half the processors before 5.1 only because they took the watch mode of a terminal (vitest #11721, fixed in 5.1.0). Now they get the default of a run, all processors but one, so the counts differ.

  The half is now set where it reaches every project: `vitest run --maxWorkers=50%` in the `test` script. The config's comment and `docs/testing.md` explain why it is not in the config.
- **`@tanstack/react-virtual` 3.14.26 (virtual-core 3.19).** The virtualiser reads the height of its scroll element from `clientHeight` instead of `offsetHeight`. That is right in a browser, but happy-dom lays nothing out. The 14 test files of the web that stubbed `offsetHeight` therefore rendered no row of the tree, and 116 tests failed.
  - A helper, `apps/web/test/layoutHeight.ts` (`useLayoutHeight`), replaces their 14 copies of the stub. It gives every element the `offsetHeight` as before, and the tree's scroll element (the element around the one with the role `tree`) the same `clientHeight`.
  - Other elements keep a `clientHeight` of 0. A global one moved the centre of the view's zoom and broke the test of a drop on a zoomed view.
  - The GUI tests confirm the tree in Chromium.
- **The SHACL engine of the installer's tests follows HealthyData again.** HealthyData `main` validates with `shacl-engine` 1.1.3, `@rdfjs/data-model` 2.1.2, and `@rdfjs/dataset` 2.0.3 (its commit `a5987dd`); the tests had 1.1.2, 2.1.1, and 2.0.2. Its transitive rdf-validation is held at HealthyData's 0.1.1 by the review fixes (`commit-summary-minor-patch-updates-review-fixes.md`).
  - 1.1.3 checks each of several `sh:not` of a shape, where 1.1.2 took one. WebArchi's shapes have no shape with more than one, and the installer's 94 tests pass.
  - `docs/testing.md`, `docs/technology-choices.md`, the header of `packages/semantic-install/test/shacl.ts`, and a comment in `scripts/lib/metamodel-turtle.mjs` name 1.1.3. ADR-0007 and the storage measurement of iteration 4 keep 1.1.2 as the version of their time.
  - `docs/technology-choices.md` said that the contract check in CI reports a version difference with HealthyData. No check does, so the row now says so.

## Not moved

- Majors, each with its own issue: TypeScript 7 (#140), `@types/node` 26 and `undici` 8 (#91), i18next 27 and react-i18next 18 (#141).
- `@playwright/test` stays on 1.63.x: its range is `~1.63.0`, so 1.65 is outside it. Moving it is a change of range with new browsers, not part of this issue.

## Archi

Nothing ported.

## Validation

- `pnpm check` (generation, types, lint, format, dependency rules, 2925 unit tests with the same 1 skipped as before, performance tests).
- `pnpm audit`: no known vulnerabilities.
- In one session on a fresh smoke stack with HealthyData `main` at `b9b68fa`, before the move of the SHACL engine: `pnpm smoke:integration`, 151 of 151 steps, and `pnpm test:gui`, 126 of 126. The SHACL engine is a dev dependency of the installer's unit tests only, so its move was checked with `pnpm check`.

## Known limitations and follow-up

- Nothing checks that the SHACL engine of the tests stays on HealthyData's version. It drifted unnoticed from 1.1.2 to HealthyData's 1.1.3. A check is issue [#160](https://github.com/SynArch-NL/WebArchi/issues/160).
