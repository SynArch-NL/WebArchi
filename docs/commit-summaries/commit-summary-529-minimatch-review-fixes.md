# Commit summary: minimatch 11.0.13, review fixes

Refs #529.

## Scope

The fixes for the agent's own review of pull request #530. It found nothing wrong in the update of `minimatch` itself, and five findings about the re-resolution of `supports-color` that came with it and about the commit summary. All five are fixed; none stays open.

## Main changes

- **The `supports-color` change reaches production** (fixed in `commit-summary-529-minimatch.md` and here). `@fastify/swagger`, a runtime dependency of `apps/app-api`, reaches `debug` through `json-schema-resolver`, so the app-api image, which `apps/app-api/Dockerfile` installs with `--prod`, now holds `supports-color` 7.2.0 and `has-flag` 4.0.0 instead of `supports-color` 10.2.2. The one difference in behaviour is in `debug`'s colours: `debug` reads a colour level from `supports-color`, which the ESM-only 10.x does not give it, so it used its basic palette; 7.2.0 does, so with `DEBUG` set on a terminal it uses 256 colours. The app-api does not set `DEBUG`. The earlier summary called the change development-only; that sentence is removed.
- **The reason for skipping the local smoke run** (fixed): the earlier summary said nothing that the stacks build changes, which is not true for the app-api image. The smoke suite and the GUI tests run in the CI run of the pull request; as the app-api's runtime tree changes, the preview is rolled out once the pull request is merged.
- **The scope of the issue** (fixed): issue #529 now names the re-resolution of `debug`'s optional peer, which pnpm makes in the same update.
- **A known limitation without an issue** (fixed): the remaining advisories of `pnpm audit` (`js-yaml`, `cross-spawn`) are reported in the conversation, where they become an issue when the user says so; the summary no longer names them as follow-up.
- **No HealthyData commit named** (fixed): the summary names HealthyData `main` at `3df54fb`, which the CI run uses.

## Archi

Nothing ported.

## Validation

- `pnpm docs:check` and Prettier on the two summaries.
- The lockfile is unchanged since the reviewed commit; `pnpm check` passed on it.
- HealthyData `main` at `3df54fb` for the CI run's smoke suite; not run locally.

## Known limitations and follow-up

None.
