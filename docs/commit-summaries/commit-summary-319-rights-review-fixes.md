# Commit summary: the review fixes of the rights of the containers (#319)

The agent's own review of [the second part of #319](commit-summary-319-rights-of-the-containers.md), pull request #672, had five findings, and the refutation refuted none (2 P2, 3 P3). All are fixed here. It found nothing that breaks an update on the volumes that an installation has.

## Findings

1. **ADR-0018 gave a false reason for keeping nginx's master root** (P2). It said that a worker that is taken over does not have the certificate's key. The workers sign with that key, so they have it in their memory. The choice stays, with what it does protect: the file of the key, so also the next one, and nginx's settings. Nginx as a user of its own would need a sidecar that hands the file over, with three capabilities.
2. **A mount of the host passed every test** (P2), Docker's socket included, though the test and the compose files say that a new exception fails until it is listed. The test named the keys to refuse, so Compose's other ways to more rights passed as well. `scripts/lib/container-rights.test.mjs` now lists what a service has instead: the two mounts of the host (Trilibre's SQL files, read-only), each tmpfs, and the namespaces that a container shares or does without. A volume of a stack has no options of its own, and a key of a service that no list names fails.
3. **The web had `NET_BIND_SERVICE`, which nothing used** (P3). Docker opens every port to every user within a container that has a network of its own (`net.ipv4.ip_unprivileged_port_start`), so nginx listens on 443 without it. The CA keeps it: its program is a file with that capability, and does not start without.
4. **ADR-0018 said that every run of the smoke stack's suites proves the rights** (P3). No suite reaches the renewal of a certificate, for which the sidecars have theirs. The ADR says so now, and that it is tried by hand after a change of them.
5. **Two comments of the parity test still left the rights to #319** (P3). They say now that these are the same in every stack.

## Tests

14 ways to give a service more rights were tried in the compose files, and each fails the test: Docker's socket and the host's root as a mount, also in Compose's long form; the SQL files writable; the processes of another service; `volumes_from`, `device_cgroup_rules`, `use_api_socket`, a privileged `post_start`, and `privileged`; the network of the host; a volume that is a folder of the host; another tmpfs; and the web's capability put back.

## Archi

Nothing ported.

## Validation

- `pnpm check` passes: 9,184 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite was not run here after this change: it runs in the pull request's CI, with Trilibre at its current `main`, and shows that nginx listens without the capability.

## Known limitations

Those of the second part itself. A Docker whose daemon is root was not tried, but read in its source.
