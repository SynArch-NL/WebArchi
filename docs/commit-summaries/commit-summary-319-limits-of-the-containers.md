# Commit summary: limits on what a container may take (#319)

## Scope

The first pull request of issue #319, on `feat/319-limits-of-the-containers` from `main` at `0719439d`. The owner chose option 2 on 2026-12-29: in the repository, with limits that an installation can set, the logs and the memory first. This workset holds the logs, the memory, and the number of processes. The rights of the containers and the versions of the base images follow in pull requests of their own.

## Changes

- **The four compose files** have a block `x-container` with the driver and the options of the log, the number of processes, and the memory without swap beside it. Every service merges it; `app-api`, `healthydata-api`, `healthydata-postgres`, and `semantic-install` have a memory of their own. Each value is a variable with its default.
- **`scripts/lib/container-limits.mjs`** (new): the eight settings, what each takes, and the variables of the compose files. A value that is no limit is refused with the name of the setting and what it takes. It gives every variable, empty for the default, so that a variable left in the environment changes no container.
- **The settings files** of the preview, production, and the demo take the settings (`preview-settings.mjs`, `production-settings.mjs`), and `scripts/stack.mjs` hands them on. The smoke stack runs with the defaults. `stop`, `down`, and `destroy` read no setting, as before.
- **Tests:** `scripts/lib/container-limits.test.mjs` (new) fails for a service of any compose file without one of the limits, for defaults that differ between the files, for a default that no longer leaves room for the heaps of a container's processes, and covers the refusals. `stack-command.test.mjs` runs an update and a reset that stop before a call of Compose, and an update that hands a limit on. The digest of production's values in `compose-parity.test.mjs` is new, as production's `web-cert`, which the preview lacks, has the limits too.
- **Documents:** ADR-0018 has the decision, `docs/measurements/container-limits.md` the measurement, `infra/docker/README.md` ("What a container may take") the settings and what happens at a limit, and `docs/testing.md` names them with the settings files and in "A running stack's log".

No part of Archi is ported.

## Validation

- **The measurement without limits:** a session of the smoke stack with Trilibre `main` at `fd524bf`: 174 of 174 smoke steps passed, and every step of the load after it did.
- **Not run yet:** `pnpm check`, and the smoke suite with the limits; the next commit has both.

## Known limitations and follow-up

- The limits are the same on every host. An installation with less memory than the defaults add up to sets lower ones.
- The health checks write most of the log of a stack without use. That is not changed here.
- Issue #319 stays open for the rights of the containers and the versions of the base images.
