# Commit summary: CI runner under its own account, shared smoke lock

## Scope

The self-hosted runners of WebArchi, HealthyData and OneDB-Scheduler move from the server's user to a dedicated account, `ghrunner`, without `sudo`, outside the `docker` group, with its own rootless Docker. The account change is server configuration, done by the server's owner outside the repository. This commit moves the machine-wide smoke lock to a file every account can open and updates the CI documentation.

## Changes

- `.github/workflows/ci.yml`: both lock steps (`checks` and `integration-smoke`) open `/var/lib/ci-locks/smoke.lock` instead of `$HOME/.ci-locks/smoke.lock`, because the runner's `$HOME` is no longer the one of local sessions. Without the shared file (a server before the change) they fall back to `$HOME/.ci-locks/smoke.lock` with a warning.
- `docs/testing.md`, "Continuous integration": the runner's account and rootless Docker; a CI run's smoke stack lives in the runner's Docker, invisible to `docker ps` as the server's user, but publishes the same host ports, so the lock still keeps local and CI runs apart; the lock's path.

## Validation

- The workflow of this pull request runs under the runner as it is now and, after the move, under `ghrunner`.

## Notes

- Local sessions take the same lock: `flock /var/lib/ci-locks/smoke.lock <command>`.
