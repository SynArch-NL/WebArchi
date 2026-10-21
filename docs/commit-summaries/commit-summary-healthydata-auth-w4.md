# Commit summary: HealthyData authentication W4, the contract of HealthyData's phase 1

## Scope

Workset W4 `healthydata-auth-contract` of [healthydata-authentication-plan.md](../healthydata-authentication-plan.md), on branch `feat/healthydata-auth-contract`, based on `feat/healthydata-auth-clients` (W1 to W3, pull request #25, not merged yet). Prepared against HealthyData's phase 1 branch `feat/auth-phase-1` at `06a295b` (HealthyData pull request #34), to be merged the day HealthyData merges it (decision 6.4): the contract snapshot and the generated client, HealthyData on `https` in both stacks with health checks that verify its certificate, and no mutation token anywhere (for the app-api the user's decision of 2026-10-21; for the installer and HealthyData the agent's choice that follows from it). **Not mergeable before HealthyData #34**: against HealthyData `main` (`988a33b`) HealthyData's health check and every caller would speak `https` to a plain HTTP listener, so neither stack would come up, and the daily CI would fail.

## Changes

- **Contract** (`pnpm healthydata:contract:update` and `pnpm generate:healthydata-client` against a smoke stack running HealthyData `06a295b`): `packages/healthydata-client/openapi/healthydata.openapi.json` and `src/generated/healthydata-api.ts`. What changed in the contract: the security scheme `bearer` (`type: http`, `scheme: bearer`, `bearerFormat: <clientId>.<secret>`) with `security: [{ bearer: [] }]` and `x-required-scopes` on every operation but `/health`; `401` and `403` responses on them; the optional header `x-on-behalf-of` on each; `x-triple-mutation-token` optional and `deprecated` (it was required). No path or schema was added or removed. Three operations that had only Nest's default success response (`"200": {}`) lost it, because the scope decorator's `401`/`403` responses replace the default: `POST /triples/transaction`, `GET /validation/capabilities` and `POST /validation/dataset`. The generated client therefore types their success body as absent; the app-api and the installer read those bodies with their own types through `send<T>`, so nothing in WebArchi changes. Reported to HealthyData as a remark in pull request #34, not as a blocker.
- **The token header's casts go:** `apps/app-api/src/healthydata/client.ts` and `packages/semantic-install/src/healthydata.ts` passed `{}` as the required header through a cast; the regenerated type lists it as optional, so the casts and their comments are removed. A configured token is still sent, as before.
- **Both stacks** (`infra/docker/docker-compose.test.yml`, `docker-compose.preview.yml`):
  - `HEALTHYDATA_API_BASE_URL` of the app-api and of `semantic-install` is `https://healthydata.webarchi-<stack>.test:3000`; both trust the root their sidecar bootstrapped (`NODE_EXTRA_CA_CERTS`, since W0);
  - HealthyData's health check is HealthyData's own one-liner over `https.get` with `ca` from `/certs/root_ca.crt` and `servername` the stack's alias, so it verifies the chain and the name the callers use; never without verification;
  - no mutation token: `TRIPLE_MUTATION_TOKEN` leaves HealthyData, `HEALTHYDATA_MUTATION_TOKEN` the app-api and the installer. The installer's credential (`webarchi-installer`, all six scopes) holds `triples:transaction` and `shapes:write` for its replacements; the app-api's (`webarchi-app-api`) holds `triples:transaction` without `shapes:write`, which the token would have added to each of its transactions;
  - the comments that said "the current image ignores" `AUTH_CLIENTS` and the TLS variables are gone.
- **`scripts/stack.mjs`:** no longer generates or passes the preview's mutation token (`.cache/preview-mutation-token`, `WEBARCHI_MUTATION_TOKEN`). An existing file in the preview's `.cache/` is left alone and unused.
- **`scripts/lib/healthydata-access.mjs`:** the default URLs of the scripts are `https://localhost:3011` (smoke) and `https://localhost:3010` (preview). With the bearer scheme in the snapshot and the URL on `https`, the smoke suite's steps of what HealthyData enforces (`401`, the app-api's `403`s, the sidecar's certificate) are required by themselves (`expectedEnforcement`, W3): a `/health` without the modes now fails them.
- **`tests/integration/measure-storage.mjs`:** renames through `POST /triples/transaction` with the scripts' credential alone; it no longer reads a token from the compose file.
- **`apps/app-api/src/config.ts`:** the default `HEALTHYDATA_API_BASE_URL` of `pnpm dev` is `https://localhost:3011`; the comments of the token and the credential say what holds since HealthyData's phase 1.
- **Documentation** that named the token or `http://` for HealthyData: `AGENTS.md` (the token configured nowhere; the stacks' HealthyData URLs; the storage measurements' exception now covered by the client secrets' one), development agreements §2, ADR-0014 (the token paragraph), ADR-0015 (the token decision, transport, consequences), `docs/testing.md` (the clients, the installation, the readiness run, the smoke steps that are required now, the storage measurement, `pnpm dev` with the root and the credential), `infra/docker/README.md`, `README.md`, the installer's CLI help in `packages/semantic-install/src/cli.ts`; the plan's W4 section ("Built"); `docs/todo.md`.

## Deviations from the plan, and why

- **The installer drops the token too, and so does HealthyData** (the plan let the installer keep it until HealthyData removes it): the installer's credential holds every scope the token grants, and a token that no caller sends would only stay configured as a credential with `shapes:write`. The code that sends a configured token stays until HealthyData removes the token and its header (plan, section 5).
- **The scripts' default URLs and the app-api's development default move to `https` as well**, not only the stacks' URLs: the published ports serve HTTPS once HealthyData's phase 1 runs, and the certificate step should be required by default.
- **HealthyData's health check names the stack's alias as `servername`**, where HealthyData's own stack names `localhost`: both are SANs, and the alias is the name that the callers verify.

No Archi source was ported.

## Validation

HealthyData `feat/auth-phase-1` at `06a295b` (HealthyData pull request #34) for all stack tests, through `WEBARCHI_HEALTHYDATA_REF=feat/auth-phase-1`; results against a phase branch say nothing about WebArchi's `main` (`docs/testing.md`).

- **The contract** (2026-10-21, 08:23 to 08:25 UTC, under the machine's smoke lock): a clean smoke stack (`pnpm stack:test:down`, then `pnpm stack:test:up`) with this branch's compose files came up with HealthyData `06a295b`: every service healthy, HealthyData's new health check over `https` included; the installer installed the profile `demo` with its credential alone; the app-api loaded the metamodel. `GET https://localhost:3011/health`, verified against the exported root, reported `authentication.mode: enforced` and `tls.mode: required` (`clientCertificates: off`, a certificate of 24 hours). `pnpm healthydata:contract:update` and `pnpm generate:healthydata-client` wrote the snapshot and the types; the stack was taken down again.
- Unit tests: `scripts/lib/healthydata-access.test.mjs` (the defaults on `https`), `apps/app-api/test/config.test.ts` (the default URL), and the tests of `scripts/lib`, the app-api and `packages/semantic-install` that this change touches; typecheck of the client package, the app-api and the installer against the regenerated types.
- `pnpm check` (generators, typecheck, lint, formatting, architecture rules, unit and performance tests) green before this commit, run under the smoke lock so as not to load the machine during other smoke runs.
- **The readiness run** (the full smoke and GUI suites on a clean smoke stack with HealthyData `06a295b`, and its evidence) ran on this commit; its results are in `commit-summary-healthydata-auth-w4-readiness.md`.

## Known limitations and follow-up

- **Merge order:** this pull request stays a draft until HealthyData #34 merges, and merges the same day; pull request #25 (W1 to W3) merges first, after which this branch is rebased onto `main`.
- **The preview** is updated after the merge, with the dataset fingerprint before and after (plan, W4); its `.cache/preview-mutation-token` is no longer used and may be deleted by hand.
- **`pnpm dev`** needs `NODE_EXTRA_CA_CERTS` with the smoke stack's root and the app-api's smoke credential in its environment (`docs/testing.md`); `pnpm dev` does not set them itself.
- **The token code** (`HEALTHYDATA_MUTATION_TOKEN`, the `mutationToken` options, the header) goes when HealthyData removes the token; W4 is repeated then, and for HealthyData's phase 1b (the `mutualTLS` scheme).
