# Commit summary: the review fixes of n3 2

Refs #142. The own review of pull request #152 at `91707b8` covered correctness, regressions, security, tests, and documentation, and each finding was then checked by an attempt to refute it. Three findings, all low. Two are handled here; there is no code change.

## Fixed

- **No stack check compared n3 2 with an installation made with n3 1.** A fresh smoke stack installs whatever the parser gives. The preview, whose assets n3 1.26.0 installed, was updated from `91707b8` with HealthyData `main` at `b9b68fa`. Its installer, now on n3 2.13.12, reported the assets current: profile `empty`, 17483 triples expected and installed, 0 missing, 0 stale, 0 inserted, 0 deleted.
- **The commit summary left out the app-api.** `apps/app-api` depends on `@webarchi/semantic-install`, so n3 2 also lands in its image. Its source only refers to the package in a comment, but its tests (the fake HealthyData, grants, sessions, metamodel, model events) import it and ran on n3 2 in `pnpm check`, as did the app-api in both smoke suites.

## Not fixed

- **`@types/n3` 1.26 describes n3 1.** There is no `@types/n3` for 2, and n3 2 ships no types. The installer uses only `Parser` and `DataFactory`, whose signatures did not change. `commit-summary-n3-2.md` records this as a limitation.

## Archi

Nothing ported.

## Validation

The preview update above (`pnpm stack:session pnpm stack:preview:update`), and the installer's log. This file only otherwise; `git diff --check` and Prettier.
