# Commit summary: the review fixes of the versions of the base images (#319)

The agent's own review of pull request #673 had seven findings (2 P2, 5 P3), and the refutation refuted none. All are handled here: six are fixed, and the last is written down as a limit of the check.

## Findings

1. **No test held that the command fails when the check or the update cannot be made** (P2). The code did so, but the step of the daily run could have turned green without comparing anything after a later edit, and every test would have passed. The command is now run for an update whose registry gives no answer, which writes nothing, and for a check whose last update is still to come; both end with 1.
2. **The routine sent a change of lego to a renewal test that has no lego** (P2): the one of the smoke stack, which has no ACME sidecar. It now names the rehearsal with `ACME_SERVER=staging` on the preview, and the smoke stack's test for step-cli alone.
3. **ADR-0018 gave an incomplete reason why PostgreSQL 16.16 asks for no step** (P3). The release notes name a fourth kind of index, that of a TOAST table after a `REINDEX CONCURRENTLY`. OneDB has such tables, and nothing runs that command, so the conclusion stays. The ADR and the earlier summary say so now.
4. **The routine did not say what to do when PostgreSQL asks for a `REINDEX`** (P3), nor that the notes of the versions in between count. It now has the command, and says that the pull request and the commit summary name it for whoever updates a stack; the rollout of production in `docs/testing.md` refers to it.
5. **An image that is mounted with `--mount=from=…`, or given to a build as `docker-image://…`, was not seen** (P3). No file has either form. The check reads both now, so an image without a pin fails there as anywhere else.
6. **The documented command that reads a CA's password from its volume named its image by the tag** (P3). It now takes the image from `ca.Dockerfile`, so it always is the one that the stack runs.
7. **A line that its publisher ends counts as the newest for ever** (P3). This stays: a check of it would need a list of end dates that somebody keeps. `infra/docker/README.md` names the limit with the dates of Node 24 and PostgreSQL 16, and ADR-0018 lists it under what is not covered.

## Tests

`scripts/lib/base-images.test.mjs`: the two exits of the first finding, and the two forms of the fifth. Five changes of one place (the exit code gone, the update that checks, and three of the patterns) each fail a test.

## Archi

Nothing ported.

## Validation

- `pnpm check` passes with `main` at `72754e9e` merged in: 9,368 unit and component tests (2 skipped) and the 32 of the performance budgets.
- The end of the maintenance of Node 24 and PostgreSQL 16 was read in the schedules of their projects on 2026-12-29.
- The smoke suite was not run again: no image, compose file, or script of a stack changed. It runs in the pull request's CI.
- Not run: the documented commands for a `REINDEX` and for the CA's password; of the latter only the part that reads the image's name.

## Known limitations

- Those of the earlier summary.
