# Commit summary: what a container may do (#319)

## Scope

The second pull request of issue #319, on top of the first one (the limits, #670). The owner chose option 2 on 2026-12-29: in the repository, for every stack. This workset takes from every container the rights that it does not use. The versions of the base images follow in a pull request of their own.

## Changes

- **The four compose files:** the block `x-container`, which every service merges, has `no-new-privileges`, no capability, and a read-only root file system. Every service names its user, but Trilibre, whose image does (#536). What a service needs beyond the block stands at its own lines, with the reason: the capabilities of the web, the CA, `ca-fingerprint`, and the certificate sidecars that hand their files to another user; the root user of the web, the sidecars, `ca-fingerprint`, and `healthydata-schema`; and the writable root file system of the services that get a secret.
- **PostgreSQL** starts as its own user, 70, instead of as root that becomes it, with a tmpfs for its local socket.
- **The web** writes in `/run`, a tmpfs, and in the new volume `web_cache`, for the bodies and answers that nginx puts aside. `infra/docker/web-entrypoint.sh` and `web-config.sh` write nginx's settings in `/run/webarchi`, where `apps/web/nginx.conf` includes them from.
- **The certificate sidecars** have `STEPPATH=/tmp/step`: the image's folder belongs to its user, in which root without capabilities may not write.
- **Tests:** `scripts/lib/container-rights.test.mjs` (new) holds the block at every service of the four files and lists the capabilities, the root users, and the reason of a writable root file system. `web-config.test.mjs` follows the new folder, and the digest of production's values in `compose-parity.test.mjs` is new, as production's `web-cert`, which the preview lacks, has the rights too.
- **Documents:** ADR-0018 has the decision and what was not chosen, its index a row, and `infra/docker/README.md` ("What a container may do") the list.

No part of Archi is ported.

## Validation

On the smoke stack under a rootless Docker, with Trilibre `main` at `fd524bf`:

- **An update of a stack that ran without these rights taken away:** a stack of `main` at `1d047509` with an imported model of 1.4 MB, then this branch on the same volumes, without a step by hand. The model's export was the same byte for byte, and the dataset had grown by the 7,091 triples of the trial's own upload alone. An upload and a slowly read download that nginx puts aside passed, and so did a backup through the function of `pnpm stack:prod:backup` and `clear-limits`.
- **The renewal:** with certificates of six minutes, all eight sidecars renewed theirs. PostgreSQL logged both signals, and the web served the serial number of the new file.
- **A crash:** in a disposable copy with production's restart policy, PostgreSQL and nginx were killed with SIGKILL. Docker started each once more, PostgreSQL recovered, the web answered, and the dataset's fingerprint was the same.
- **A capability less,** in the same copy: without `DAC_OVERRIDE` a sidecar could not read its key at the renewal, without `FOWNER` it could not set the mode of the new certificate, and without `KILL` it logged that it sent the signal while PostgreSQL received none. Without `NET_BIND_SERVICE` the CA did not start.
- **The preview's ACME sidecar,** in the same copy: the real lego wrote its account key in the state volume, and the sidecar installed a certificate for the web. The server was the stack's own CA, which knows no ACME, so no certificate was obtained.
- **The way back:** `main` started on the same volumes, with the same fingerprint of the dataset.
- **The full smoke suite** on empty volumes: 174 of 174 steps passed.
- **`pnpm check`:** passed, with 9,180 tests in 464 files and the 32 of the performance budgets.
- **The tests themselves:** 23 changes that undo a part of this one, in a disposable copy, such as a file without one line of the block, a service without the block, a capability more, a service as root, a writable root file system without a secret, or PostgreSQL's sidecar without `KILL`. Each failed at least one test.
- **Not run:** a Docker whose daemon is root, for which the images and Docker's source were read; a start of the preview, production, or the demo with the new files; a certificate from Let's Encrypt; nginx with one of its four capabilities less, which are read from its source; and the GUI suite, which CI runs.

## Known limitations and follow-up

- The root file system of the CA, the sidecars, and the app-api stays writable, as long as Compose hands on their secrets from variables.
- The certificate sidecars and nginx's master are root in their containers.
- The scripts read the CA's root from its volume with a container of their own (`scripts/lib/pki.mjs`), which is not a service of a stack and does not have the block.
- Issue #319 stays open for the versions of the base images.
