# 0018. The production stack behind the host's reverse proxy

- Status: Accepted
- Date: 2026-11-15

## Context

WebArchi goes public as a production installation, separate from the preview: its own data, `main` only, on a host of its own behind a reverse proxy there that serves the public name over HTTPS on 443 (issue #137). The host, its proxy, and the public name in DNS belong to the environment. The repository provides the stack that the proxy fronts, and the commands that a rollout runs.

Earlier decisions frame it:

- [ADR-0016](0016-end-user-authentication-and-https.md): nginx terminates TLS with one configuration in every environment.
- The plan's section 2.7 (`docs/end-user-authentication-plan.md`) gives production "the same ACME sidecar, or the organisation's CA" and HSTS of a year.
- The user's request of 2026-11-02 puts a host's proxy in front of the web, with the client's address taken from `X-Forwarded-For` of a trusted proxy alone.
- [ADR-0015](0015-access-to-healthydata.md): one client per caller with the least scopes.

## Options

1. **The web's certificate behind the proxy:**
   - (a) a Let's Encrypt certificate for the public name through the ACME sidecar, as in the preview;
   - (b) a certificate of the stack's own CA, which the proxy verifies against the exported root;
   - (c) plain HTTP on the loopback interface.
2. **What the stack publishes:** the web, the app-api, and HealthyData on the loopback interface, as in the preview; or the web alone.
3. **The client for test scripts** (`webarchi-smoke`, with every scope): keep it, as in the preview; or leave it out.
4. **The trusted proxy:** an installation setting, as in the preview; or fixed to `net-web`'s gateway.

## Decision

1. **(b), the stack's own CA.** The proxy terminates TLS for the public name and opens TLS again to `https://127.0.0.1:5275`. It verifies the web by the name `localhost` against `.cache/pki/production/root_ca.crt`, which `pnpm stack:prod:up` exports from the stack's pinned CA. This needs no DNS credentials and no second public certificate, keeps TLS on the hop, and keeps the one nginx configuration. (a) adds a deSEC delegation and a token for a name whose public certificate is the proxy's anyway. (c) would need a second nginx configuration.
2. **The web alone, on `127.0.0.1:5275`.** The health check reaches the app-api through the web, as the proxy does. The backup reads the database over PostgreSQL's local socket in its container.
3. **Without the client for test scripts.** No suite or measurement runs against production. Its key on the host's disk would hold `shapes:write` and `validation:audit`.
4. **Fixed to `net-web`'s gateway (`10.231.23.1`).** The web publishes on the loopback interface only, so every connection comes from a process on the host, which Docker brings in from the gateway. nginx takes the client's address from the proxy's `X-Forwarded-For` with `real_ip`, and the app-api trusts nginx's fixed address.

With these:

- HSTS of a year for the public name, as the plan sets.
- The profile `empty`, fixed in the compose file.
- No `down`, `destroy`, or `reset`.
- `up` and `update` build a clean checkout of a commit on `origin/main`, and check it again after the build. They need no stack lock on the production host, and take it where `STACK_LOCK_DIR` is set.
- `pnpm stack:prod:status` is the health check by exit code.
- `pnpm stack:prod:backup` writes a `pg_dump` that `pg_restore` reads back in full before the dump gets its name.

## Consequences

- The proxy's configuration names the exported root and the name `localhost`. A new CA (a lost `ca_data`) means a new root for the proxy, so the CA's volume and the `.cache/production-*` files go with the host's own backup. The database dump does not hold them.
- Every local process on the host that reaches `127.0.0.1:5275` can name a client's address, as with the preview behind a proxy. This is acceptable on a host without untrusted local processes.
- No script on the host reaches production's HealthyData. `healthyDataEndpoint` refuses the stack, and `pnpm healthydata:check production` reads the image's label.
- A restore is not scripted. Iteration 22 holds "backup and restore of OneDB" ([#101](https://github.com/SynArch-NL/WebArchi/issues/101)).
- The commands, the files, and a rollout are in `docs/testing.md`, "Production stack". The layout is in `infra/docker/README.md`, "The production stack".
