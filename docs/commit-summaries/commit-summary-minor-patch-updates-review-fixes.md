# Commit summary: the review fixes of the minor and patch updates

Refs #156. The own review of pull request #159 at its first commit was the full form (correctness, regressions and edge cases, security, tests, documentation and the agreements), and each finding was then checked by an attempt to refute it. Seven findings survived; six are fixed here, and one stays with its reason.

## Fixed

- **The SHACL tests did not validate as HealthyData does.** shacl-engine 1.1.3 allows `rdf-validation ^0.1.0`, so the tests got 0.1.2, while HealthyData `main`'s `package-lock.json` locks 0.1.1. 0.1.2 gives the `xsd:string` pattern the Unicode flag and accepts emoji, which 0.1.1 refuses (the reason for ADR-0007's text shapes).
  - `pnpm-workspace.yaml` now overrides `shacl-engine>rdf-validation` to 0.1.1, with its reason.
  - A comparison of shacl-engine's dependency tree with HealthyData's lockfile now matches in every package that shapes validation: rdf-validation, grapoi, rdf-literal, the `@rdfjs` packages, Comunica, and n3.
- **The commit summary was wrong in two places.** It said the lockfile changed only through the updated packages, and that the engine followed HealthyData again. `commit-summary-minor-patch-updates.md` now names the Comunica move (4.5 to 5.4, as HealthyData has it) and points here for rdf-validation.
- **The comment in `scripts/lib/metamodel-turtle.mjs`** named rdf-validation 0.1.1 while the tests ran 0.1.2. It is true again, and now names the override.
- **The rule in `docs/technology-choices.md`** said to follow HealthyData's `package.json`. It now says HealthyData's `package-lock.json`, transitive versions included, with an override where shacl-engine's range would take a newer one.
- **`docs/testing.md`** said that a tree test stubs `offsetHeight`. It now names `useLayoutHeight` and the `clientHeight` of the scroll element.
- **The test helper and its copies.**
  - `useLayoutHeight` finds the tree's scroll element by a child with the role `tree` (`:scope > [role="tree"]`), not by its first child, so another element before the tree does not silently give it a height of 0.
  - The 14 test files lose their own comment above the call, which the helper's header explains.

## Not fixed

- **The half of the processors is a flag of the `test` script, not of the config.** A direct `vitest` run (an IDE, `pnpm exec vitest`) runs the projects of `apps/*` and `packages/*` on all processors but one. It did so before this pull request as well: the config's `maxWorkers` never reached those projects, and only a terminal's watch default gave them half (vitest #11721). Vitest has no setting at the root that projects of a glob inherit. `pnpm test`, `pnpm check`, and CI use the script. The config's comment and `docs/testing.md` say so.

## Archi

Nothing ported.

## Validation

- `pnpm check`: 2925 unit tests, the same 1 skipped as before; the installer's tests on rdf-validation 0.1.1.
- `pnpm audit`: no known vulnerabilities.
- No new smoke run: the changes are the tests' SHACL engine, test helpers, comments, and documents. The smoke and GUI run of the first commit covers the application.

## The external review

The external review of `064dd92` found one point (P1), fixed in the commit after it: the limitation "nothing checks that the SHACL engine of the tests stays on HealthyData's version" in `commit-summary-minor-patch-updates.md` linked to no issue, as `AGENTS.md` asks of follow-up work. It is issue [#160](https://github.com/SynArch-NL/WebArchi/issues/160), and the limitation links it.
