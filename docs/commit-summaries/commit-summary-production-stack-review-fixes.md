# Commit summary: the review fixes of the production stack

Refs #137.

## Scope

The fixes of the own review of pull request #144 (the full form, posted as a comment review on `c3a1d9b`): eight findings stand and are fixed here, one is refuted.

## Fixed

- **F1, the backup's read-back:**
  - `pg_restore --list` read only the table of contents and exited, while the rest of the dump was still being written into `docker exec -i`. On a large dump that write could fail with `EPIPE` and throw away a valid backup. A dump cut off after its table of contents passed.
  - The backup now pipes the whole dump into `pg_restore --verbose --file=/dev/null`, which reads it to its end, decodes every table's rows, and restores nothing. The backup counts the tables from pg_restore's "processing data for table" lines. A dump cut off fails (checked on the test stack: a dump cut at 100 KB exits 1).
  - A stand-in test pipes a dump of 24 MiB through, and one that stops early on 8 MiB reports pg_restore's error.
- **F2, the lock:** `up` and `update` of the production stack take the repository's stack lock where `STACK_LOCK_DIR` is set, on a machine with the development stacks, as they sync the same clone of HealthyData. Where it is not set, on the production host, they run without it, as #137 asks.
- **F3, the checkout during the build:** after `compose up --build`, `up` and `update` check the checkout again (`requireUnchangedCheckout`). They fail when HEAD or the tree changed during the build, as the images may then hold other code than the revision they report.
- **F4, `run()`:** the exit of the command is awaited on every path (`Promise.allSettled`), so a `docker` that cannot start is the error thrown, not an unhandled rejection. A stream that fails stops the command, and its error goes into the message with the command's stderr. A stand-in test runs without `docker` on the PATH.
- **F5, the host scripts:** `healthyDataEndpoint` (and so `healthyDataAccess`) refuses every stack but the preview and the smoke stack. `healthydata-certificates.mjs` and `healthydata-fingerprint.mjs` accept only those two, as their usage said.
- **F6, the documented `printf`:** it had a quote escaped inside single quotes, a shell syntax error; it now writes `'<admin-address>'`.
- **F7, the record of the choices:** they touch security and the architecture, so they are [ADR-0018](../adr/0018-production-stack.md), with its options, instead of a row in the second table of the index.
- **F8, the collecting stream:** it is gone with F1, as pg_restore's standard output is no longer read.

Also documented: the lock where `STACK_LOCK_DIR` is set, the check after the build, and the full read-back (`docs/testing.md`, `infra/docker/README.md`, `AGENTS.md`, the development agreements).

## Refuted

- `scripts/lib/production-settings.mjs:30` is a third KEY=VALUE parser beside those of the preview's settings and mail. One shared parser is the scope of #131, and this pull request does no more than #137. #131 now names the production reader.
- F7 also claimed that the user had to decide these choices as an open issue. The plan's section 2.7 already leaves production "the same ACME sidecar, or the organisation's CA", with HSTS of a year. The trusted proxy follows the user's request of 2026-11-02.

## Validation

- `pnpm check`.
- On the test run of the production stack (HealthyData `main` at `6435479`), `stack:prod:update -- --allow-unmerged` in a session (`STACK_LOCK_DIR` set) rebuilt the stack with these fixes and ended healthy, with every table unchanged.
- `stack:prod:backup` wrote a dump that pg_restore read in full (21 tables' rows) and recorded the running revisions.
- A run with `STACK_LOCK_DIR` set and no session was refused.
- The test run was removed by hand afterwards.

## Known limitations

Those of `commit-summary-production-stack.md`.
