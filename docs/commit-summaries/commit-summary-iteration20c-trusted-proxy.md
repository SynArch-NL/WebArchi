# Commit summary: iteration 20c, workset E9, the client's address behind Caddy on the host

## Scope

Workset E9 of iteration 20c, on `email-login` in pull request #47, at the user's request of 2026-11-02 to take into this branch what the brief `<brief>` of another session describes. This machine becomes the web host reachable from the internet, with Caddy on the host as the front door for every public name (decision O9 of the user's migration plan): Caddy terminates TLS for `<preview-name>` and passes the request on to `https://127.0.0.1:5273`. Docker's userland proxy brings those connections to nginx from `net-web`'s gateway, `10.231.18.1`, so every client from outside would have reached the app-api with one address, and one attacker could have exhausted the login limits per client address for everyone. nginx now takes the client's address from `X-Forwarded-For` on a trusted proxy's connection only.

Not changed, as the brief asks: Caddy's site, the router, DNS, and the web's HSTS (Caddy sets HSTS only when the app does not).

## Changes

- `infra/docker/web-config.sh` (new): writes nginx's settings from the environment into `/etc/nginx`, `hsts-hosts.conf` (moved here from the entrypoint, unchanged) and `real-ip.conf`: for every address or CIDR range of `WEBARCHI_WEB_TRUSTED_PROXY` (comma-separated) `set_real_ip_from`, then `real_ip_header X-Forwarded-For` and `real_ip_recursive on`, so that the rightmost address that is no trusted proxy counts; empty, nothing, and nginx ignores every `X-Forwarded-For`. Anything but addresses and CIDR ranges is refused, and nothing is written then. `web-entrypoint.sh` runs it; `apps/web/Dockerfile` copies it; `apps/web/nginx.conf` includes `real-ip.conf` in its TLS server. The `X-Forwarded-For $remote_addr` to the app-api stays: `$remote_addr` is then the client's address.
- `infra/docker/docker-compose.preview.yml`: `WEBARCHI_WEB_TRUSTED_PROXY: 10.231.18.1`, `net-web`'s gateway. A client on the LAN that reaches `:5273` directly comes in through Docker's DNAT with its own address, which is not trusted, so a forged header from the LAN counts for nothing.
- `infra/docker/docker-compose.test.yml`: `WEBARCHI_WEB_TRUSTED_PROXY: 127.0.0.1`, the web container's own loopback, which no client reaches. The brief proposed the smoke stack without a trusted proxy; the loopback keeps its behaviour for every client (the host's requests come from the gateway, which is not trusted) and lets the smoke suite test both paths.
- `tests/integration/smoke-suite.mjs`: the step "web takes the client address from the X-Forwarded-For of a trusted proxy only": a request from the host with a forged `X-Forwarded-For: 203.0.113.9` reaches the app-api with another address; one from inside the web container with `198.51.100.7, 203.0.113.10` reaches it with `203.0.113.10`. What the app-api saw comes from its request log (Fastify's `req.remoteAddress`).
- `scripts/lib/web-config.test.mjs` (new): no trusted proxy, one, and a list with a CIDR range and IPv6; the refusals; the HSTS host as before; both stacks' values, the preview's being the first address of `net-web`'s subnet; the Dockerfile, the entrypoint, and nginx's include.
- Documents: `infra/docker/README.md` ("The web": the front door, the setting, a table of both stacks' values, the remaining risks), `docs/testing.md` (the LAN on 443 through Caddy after the publication, `:5273` until then, the ACME sidecar kept; the smoke step), section 2.7 of `docs/end-user-authentication-plan.md`, `AGENTS.md` (the preview's address after the publication), `docs/todo.md`.

## Remaining risks

- `10.231.18.1` is the source address of every local process on this machine that reaches `127.0.0.1:5273`, not of Caddy alone: such a process can choose the client's address after this change. That is acceptable once no agents run on the machine (after the move to Overlord). The published port is closed from outside by the host's firewall. A Docker network of Caddy's own would be stricter, but Caddy runs on the host.
- Clients on the LAN that come in through the router's hairpin NAT appear as the router's address (`<router-address>`) and share one count in the login limits; acceptable, and the host's banning of repeated failures never bans private addresses.

## Archi sources

None.

## Validation

- `pnpm check` (generation, typecheck, lint, format, depcruise, 2647 unit tests in 233 files, 10 performance tests): clean.
- The stack run on the smoke stack under the machine-wide lock, with HealthyData at `origin/main` `7a96e79`, with workset E8 in it: 138 of 138 smoke steps and 112 of 112 GUI tests; the stack down afterwards. The new step: "from the host 10.231.17.1, the forged 203.0.113.9 ignored; through the trusted loopback 203.0.113.10, the 198.51.100.7 before it ignored".
- Not performed: the preview, which gets this with its next update; Caddy's side, which is the user's.

## Known limitations and follow-up

- The user's steps after the update (the brief, "Daarna"): the host's place in the network and the router's rules, the A record's TTL to 300 a few hours before, the A record to the public address and right after it the Caddy site's activation (`<the host's command>`), and the checklist per app of the migration plan.

The installation's values in this summary were replaced by placeholders, and the host's own set-up by a generic description, on 2026-12-04 (#291).
