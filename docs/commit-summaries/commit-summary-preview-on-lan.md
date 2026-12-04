# Commit summary: the preview on the local network

## Scope

On the user's request (2026-10-15), the web of the `webarchi-preview` stack is reachable from other devices on the local network, at the same port 5273. The user accepted the security risk: the local network is a sufficiently safe environment for the preview. The change lands on the branch of iteration 12 and goes in with pull request [#16](https://github.com/SynArch-NL/WebArchi/pull/16).

## Changes

- **`infra/docker/docker-compose.preview.yml`:**
  - The web publishes `5273:80` on all interfaces, instead of `127.0.0.1:5273:80`.
  - The app-api (3200), HealthyData (3010), and PostgreSQL (5442) stay bound to `127.0.0.1`. The browser reaches the app-api only through the web's `/api` proxy (`apps/web/nginx.conf`), so nothing else needs to be reachable. The `TRIPLE_MUTATION_TOKEN` stays on the server side, behind that proxy.
- **The smoke stack is unchanged:** every one of its ports stays on `127.0.0.1`.
- **No code changes:**
  - the web calls the app-api by the relative path `/api`, so it works on any host name;
  - nginx answers every host name (`server_name _`);
  - the app-api has no check of the host or the origin that a LAN address would fail.
- **Documentation:**
  - `AGENTS.md`: the preview's web address on the network.
  - `docs/development-agreements.md` §10: the exception, its reason, and its risk. The preview has no sign-in, so anyone on the network can read and change its models.
  - `docs/testing.md` and `README.md`: the same exception.

## Validation

- **Preview:** rolled out with `pnpm stack:preview:update` (install profile `demo`, data kept).
- **The web on the LAN address:** the web and the app-api through its proxy answer at the machine's LAN address (`http://<lan-address>:5273` on this machine).
- **Still local:** the app-api, HealthyData, and PostgreSQL do not answer on the LAN address.
- **Not run:** no unit, smoke, or GUI tests. The change touches only the port binding of the preview, which no test uses; the smoke stack, which the tests use, is unchanged.
- **Not checked:** a device other than this machine. Whether other devices get through depends on the Windows firewall, which the user manages.
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- **The Windows firewall:** it may block inbound connections to port 5273.
  - On this machine, Docker Desktop's inbound rule "Docker Desktop Backend" allows both the private and the public profile.
  - The Wi-Fi network is classed as public.
  - If another device still cannot connect, the user allows inbound TCP 5273 themselves.
- **The machine's LAN address:** it can change, unless the router reserves it.

The installation's values in this summary were replaced by placeholders on 2026-12-04 (#291).
