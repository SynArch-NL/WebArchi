# Commit summary: restart policy for the preview's PostgreSQL (W0)

## Scope

On branch `feat/healthydata-pki`, after the user's decision on review finding 5 of `commit-summary-healthydata-auth-w0-review-fixes.md`: the preview's PostgreSQL gets `restart: unless-stopped`, so that the preview comes back on its own after a crash or a restart of Docker. Builds on `commit-summary-healthydata-auth-w0.md`.

## Changes

- `infra/docker/docker-compose.preview.yml`: `restart: unless-stopped` on `healthydata-postgres`, with a comment. Every other long-running service of the preview already had it (the CA, the sidecars, HealthyData, the app-api, the web); the one-shot services keep `restart: 'no'`.
- `infra/docker/README.md`: the PostgreSQL section names the policy and what happens to the sidecar that shares PostgreSQL's PID namespace.

## Validation

- In a throwaway stack with HealthyData's phase 0 layout (`init: true`, the sidecar with `pid: "service:postgres"`, `RELOAD_PROCESS: postgres`) and `restart: unless-stopped` on PostgreSQL: killing the postmaster made both PostgreSQL and its sidecar restart (restart count 1 each); the sidecar joined the new PID namespace, issued a certificate and reloaded PostgreSQL; PostgreSQL ran its crash recovery and accepted connections.
- `docker compose config -q` and `prettier --check` of the compose file. The preview gets the change with `pnpm stack:preview:update`; dataset fingerprint before and after in the pull request. HealthyData `main` `c4ecffd`.
- `pnpm check` not run locally for this configuration-only change; CI runs it on the pull request.
- A restart of the Docker daemon itself was not tested (no root on the development machine).

## Known limitations

- After a restart of Docker, the containers start in no particular order: the sidecar may restart a few times until PostgreSQL runs, and PostgreSQL starts with the certificate of the previous run until its sidecar has issued a new one (an expired one when Docker was down for more than a day).
