# Commit summary: the ACME sidecar's test counts only its own sleeper

## Scope

`pnpm check` failed in `scripts/lib/acme-sidecar.test.mjs`, in "obtains a certificate, installs it for nginx, is healthy, and stops on SIGTERM", whenever the preview ran in rootless Docker under the user who runs the tests. This workset makes the test's check for a process left behind look only at the sidecar that the test started.

## Cause

After the sidecar has stopped, the test looked for any `sleep 86400` of the current user. That filter dates from pull request #46, when the preview's sidecar, a container on the same machine, slept as root. In rootless Docker a container's root is the host user who runs Docker, so the preview's sleeper is a process of that same user and the check found it. A CI runner has no preview under its own user, so only a local run showed this.

## Changes

- **`withSidecar`** starts the sidecar with `detached: true`, in a process group of its own that its children stay in, and answers that group's id. Only the sidecar itself gets the `SIGTERM`, as before, so its children still have to end by its own doing.
- **The check** is `pgrep -g <group> -f '^sleep 86400$'` instead of `pgrep -u <uid> -f '^sleep 86400$'`.

The sidecar's script does not change.

Comparable paths: no other test looks at the processes of the machine (`pgrep`, `pkill`, `pidof`, and `/proc` searched in `scripts`, `tests`, `apps`, `packages`, and `infra`; the `pkill` of `infra/docker/pki/issue-and-renew.sh` runs inside a container).

## Validation

- `scripts/lib/acme-sidecar.test.mjs` with the preview's sleeper running under the same user: 8 of 8 tests pass; before this change the test failed with that process's id.
- The check still catches a leak: with the `kill` and the `wait` of `stop()` in `infra/docker/pki/acme-issue-and-renew.sh` removed for one run, so that the sleeper survives, the test failed with the id of the sleeper left behind. The script was restored and that process ended.
- `pnpm check`, with the preview running: green.
- No stack test was run: only a unit test changes, and no smoke test, round-trip test, golden image, or runtime contract is affected, so no HealthyData commit applies and the preview needs no rollout. CI runs the smoke suite on the pull request.

## Known limitations

- A test run interrupted in a terminal no longer signals a sidecar that is running at that moment, as a detached process does not get the terminal's interrupt. The tests hold their sidecars for about 50 ms each, the retry test for about a second. An interrupt in that time can leave the sidecar and its sleeper running until someone ends them.
