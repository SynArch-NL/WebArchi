# Commit summary: the versions of the base images (#319)

## Scope

The third and last pull request of issue #319, on top of the rights of the containers (#672). The owner chose option 2 on 2026-12-29: base images pinned by version, by digest for production, with an update routine. This workset pins them, adds the routine, and lets the daily run of CI say when an update is due.

## Changes

- **The pins:** every `FROM` of the stacks' Dockerfiles and every `image:` of the four compose files is a full version with the digest of its index over all architectures, and so is the image with which `scripts/lib/pki.mjs` reads a CA's volume. Each is what the tag gave on 2026-12-29: `node:24.24.0-bookworm-slim`, `nginx:1.30.9-alpine`, `postgres:16.16-alpine`, and step-ca 0.30.2, step-cli 0.31.0, lego v4.29.0, and mailpit v1.33.0 as they were.
- **The routine:** `scripts/base-images.mjs`, as `pnpm images:check` and `pnpm images:update`, with its rules in `scripts/lib/base-images.mjs`. It asks Docker Hub through its HTTP API, without a login and without Docker, within a minute. The update writes every place at once and the day in `infra/docker/base-images.json`, or nothing when one image got no answer.
- **CI:** the job `dependency-audit`, which no pull request runs, has `pnpm images:check` as its second audit. It fails when a pin is behind and the last update was four weeks ago or longer. A registry that does not answer is a warning until the last update was eight weeks ago. `scripts/lib/ci-workflow.test.mjs` holds the step.
- **Tests:** `scripts/lib/base-images.test.mjs` (new) fails for an image of the repository without a full version or a digest, for one image in two versions, and for an image that no line knows. It tries the check and the update against recorded answers of Docker Hub (`scripts/lib/base-images.recorded.json`), in checkouts of its own.
- **Left at its tag:** `scripts/archi-images/Dockerfile`, which draws Archi's reference images by hand and for no stack. It draws with packages that it installs from Ubuntu on that day, which a digest would not hold, and it checks Archi by its checksum.
- **Documents:** ADR-0018 has the decision, what was not chosen, and what is not covered; its index the row; `infra/docker/README.md` ("The base images") the list and the steps of an update; `docs/testing.md` the daily run; and `docs/technology-choices.md` the table of what is pinned.

No part of Archi is ported.

## PostgreSQL's data

- **The pin is what the tag gives:** `16-alpine` and `16.16-alpine` had the same digest on 2026-12-29. A host that downloaded an earlier 16 goes to 16.16 with its next update.
- **A minor version needs no migration.** The notes of 16.16 ask to rebuild btree indexes on `bpchar` columns without a length, GIN indexes, `gist_trgm_ops` indexes, and the index of a TOAST table after a `REINDEX CONCURRENTLY`. Trilibre's SQL at `fd524bf` makes btree and hash indexes only, and none on such a column; OneDB has TOAST tables, but nothing in Trilibre or here runs that command.
- **The order of texts stays:** the compose files give `initdb` no options, so the database has the C library's collation, PostgreSQL 16's default. In an Alpine image that library is musl, whose `strcoll` is `strcmp`. Trilibre's SQL names no collation. This was read in the sources, not in a running database.

## Validation

- **The full smoke suite** on a fresh smoke stack, with Trilibre `main` at `fd524bf`: 174 of 174 steps passed. Its log shows the stack's images built from the pins, but for lego, which the smoke stack does not have.
- **`pnpm check`:** passed, with 9,348 tests in 467 files and the 32 of the performance budgets. In a run before it, on a busy machine, the case of #360 in `apps/app-api/test/reads-at-once.test.ts` counted 24 round trips instead of 25; it passed alone and in the run after, and this change touches no source of the app-api.
- **The routine against Docker Hub:** `pnpm images:update` wrote the pins of this workset from the tags that were there before, a second run changed nothing, and `pnpm images:check` ended with 0.
- **The tests themselves:** 35 changes of one place, such as a Dockerfile back at its tag, one compose file at another patch release, versions compared as text, a list of tags in pages, a missing time limit, a registry whose silence fails at once or never, or the step of CI gone, forgiving, or on pull requests. Each failed at least one test.
- **Not run:** a start of the preview, production, or the demo with the pins; the build of the ACME sidecar, which only the preview has; an update of a volume that an earlier PostgreSQL 16 wrote; a build for another architecture than x64; the step in CI itself, which runs for the first time in the daily run after the merge; and the GUI suite, which CI runs.

## Known limitations and follow-up

- Nothing watches advisories against an image. A fix that cannot wait is taken with `pnpm images:update` on that day.
- For the four images that are held at a version, the check names a newer version and never fails for it. On 2026-12-29 there were step-ca 0.31.0, step-cli 0.31.1, lego v4.35.2, and mailpit v1.35.1.
- Trilibre's Dockerfile follows `node:22-bookworm-slim`, so a build of the storage core can still differ from host to host.
- This closes issue #319.
