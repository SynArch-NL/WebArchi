# HealthyData authentication: impact and implementation plan for WebArchi

Status: note and plan, written on 2026-10-18 on branch `docs/healthydata-auth-impact` (from `main` at `8dccc59`). No code changes. Source: HealthyData pull request #31 (branch `docs/auth-adr-and-implementation-plan`, `6098e25`), with `docs/architecture/adr-0001-authentication-and-authorization.md` and `docs/architecture/authentication-implementation-plan.md`. That ADR is still `proposed`. This plan follows HealthyData's phases and is updated when the ADR or its phasing changes. When the worksets are scheduled, they move into [development-plan.md](development-plan.md) and an ADR records the decisions of section 6.

## 1. What changes in HealthyData

HealthyData (HD) will behave towards its callers as a database does: it authenticates services, enforces coarse scopes, and keeps an audit trail. The authorisation of end users stays with the application API, for WebArchi the app-api.

| HD phase | Change | Consequence for callers |
| --- | --- | --- |
| 1 | Every endpoint except `/health` and the OpenAPI documents requires `Authorization: Bearer <clientId>.<secret>`. Clients are configured in `AUTH_CLIENTS` (JSON with the SHA-256 hash of the secret and the scopes). | No header gives `401`; a missing scope gives `403`. |
| 1 | The scopes:<br>`triples:read`: all `GET /triples*` and `POST /triples/subjects/search`<br>`triples:write`: `POST /triples`, `POST /triples/batch`<br>`triples:transaction`: `POST /triples/transaction`<br>`shapes:write`: additionally, for any write that creates or deletes SHACL shape triples<br>`validation:read`: `GET /validation/capabilities`, `GET /validation/subjects/:id/shapes`<br>`validation:audit`: `POST /validation/*` | Every caller gets a client with exactly the scopes it needs. |
| 1 | `TRIPLE_MUTATION_TOKEN` and the header `x-triple-mutation-token` keep working for one release on `POST /triples/transaction` only, then disappear. HD's OpenAPI gains a bearer scheme and marks the header deprecated. | `HEALTHYDATA_MUTATION_TOKEN` and the generated client's header parameter are replaced; the contract snapshot changes. |
| 1 | The optional header `x-on-behalf-of` with an opaque user identifier is logged and set as a PostgreSQL session setting. | HD's audit line can name the WebArchi actor. |
| 1 | `AUTH_DISABLED=true` allows an empty client list, outside production only; in production HD refuses to start without a client. | A stack without clients and without that switch answers `401` to everything while its health check stays green. |
| 2 | HD connects as the runtime role `onedb_api` (DML only on the 16 OneDB tables); the schema is applied by the owner role. `DB_SSL_MODE` (`disable`, `require`, `verify-full`) replaces `DB_SSL`. HD's own compose reads secrets from `.env` with `${VAR:?}`. | WebArchi's compose files must create the role and set the new variables. |
| 3 (optional) | JWTs from a client-credentials flow in the same `Authorization` header. | Relevant once WebArchi has an OIDC provider (iteration 20). |

The ADR sets a hard requirement for every consumer: the application API authenticates and authorises its end users itself, never exposes HD to browsers or proxies its routes unchanged, and states this in its architecture documentation.

## 2. How WebArchi uses HealthyData today (verified)

| Caller | Routes | Scopes after phase 1 | Source |
| --- | --- | --- | --- |
| app-api, reads | `GET /triples` (subject or predicate filter, limit 1000), `POST /triples/subjects/search`, `GET /health`, `GET /validation/capabilities` | `triples:read`, `validation:read` | `apps/app-api/src/healthydata/client.ts` (`GET /triples` at :204-224 and :329-335; search at :257-293; health at :300; capabilities at :316-327), on `packages/healthydata-client/src/api.ts` (`send()` at :89-96) |
| app-api, writes | `POST /triples/batch` (no token) and `POST /triples/transaction` (dry run and commit with `expectedStateHash`, the only call with `x-triple-mutation-token`) | `triples:write`, `triples:transaction` | `client.ts` (batch at :345-362; transaction at :226-251, header at :240); callers in `apps/app-api/src/models/model-store.ts` (:189, :200, :249, :257, :269) and `routes/health.ts:59` |
| `semantic-install` (one-shot compose service on every stack start) | capabilities, subject search, `GET /triples`, `POST /triples/batch` (including `archimate-shapes.ttl` and `modelling-shapes.ttl`), `POST /triples/transaction` with the token, `POST /validation/dataset` | `triples:read`, `triples:write`, `triples:transaction`, `shapes:write`, `validation:read`, `validation:audit` | `packages/semantic-install/src/healthydata.ts` (:153, :178, :206, :229, :243-262, :275-280), `install.ts` (:322-391), `assets.ts:13-18`; environment in `cli.ts:6-11` and `cli-args.ts:46-58` |
| Smoke suite, direct | `/health`, `/validation/capabilities`, `/docs/openapi.json` (public), subject search, `GET /triples`, `POST /validation/dataset` | `triples:read`, `validation:read`, `validation:audit` | `tests/integration/smoke-suite.mjs` (`WEBARCHI_SMOKE_HEALTHYDATA_URL` at :39; calls at :98-189) |
| Read smoke | `GET /triples?offset=` for the dataset fingerprint | `triples:read` | `tests/integration/read-smoke.mjs:44-55` (used at :342, :903) |
| Storage measurement | `GET /triples`, `POST /triples/transaction` with the token read from the compose file, `POST /validation/dataset`, `GET /validation/capabilities` | `triples:read`, `triples:transaction`, `validation:read`, `validation:audit` | `tests/integration/measure-storage.mjs` (:81-89, :138, :157-158, :195, :216); the documented exception of `AGENTS.md:41` and development agreements §2 (:44) |
| Contract check | `GET /docs/openapi.json` compared with the snapshot of the generated client | public | `tests/integration/smoke-suite.mjs:108-124`, `scripts/healthydata-contract.mjs:42`, `packages/healthydata-client/openapi/healthydata.openapi.json` and `src/generated/healthydata-api.ts` (both contain `x-triple-mutation-token`) |
| `healthydata-schema` (compose service) | `psql -f "OneDB Postgres.sql"` and `ANALYZE` as the owner `onedb` on every start | none in HD; owner role | `infra/docker/docker-compose.test.yml:37-60` and the preview equivalent |

Infrastructure:

- **HD source:** the stacks build HD from `.cache/healthydata`. `pnpm stack:* up` and `update` move that clone to HD `origin/main` first and refuse a stack that does not run it (`scripts/stack.mjs:6`, `:94`; `scripts/lib/healthydata.mjs:88-120`).
- **CI:** clones HD with `HEALTHYDATA_REPO_TOKEN`, runs the smoke and GUI suites, and also runs daily on a schedule (`.github/workflows/ci.yml:9-11`, `:60-122`).
- **Compose:**
  - HD runs as `DB_USER: onedb` (the owner) with the development passwords `webarchi-smoke` and `webarchi-preview`.
  - The smoke stack sets `TRIPLE_MUTATION_TOKEN` to a fixed value that is not secret.
  - The preview receives a token that `scripts/stack.mjs:51-58` generates into `.cache/preview-mutation-token`.
- **Ports and proxying:**
  - HD (`3011`, `3010`) and PostgreSQL (`5443`, `5442`) publish on `127.0.0.1` only.
  - The preview web is reachable on the local network on `5273`, at the user's request (`commit-summary-preview-on-lan.md`).
  - nginx and Vite proxy only `/api` (`apps/web/nginx.conf:10-21`, `apps/web/vite.config.ts:10-12`).
  - The app-api re-exposes no `/triples` or `/validation` route (`AGENTS.md`, architecture boundaries).
  - WebArchi therefore already meets the ADR's "no proxy" requirement.
- **End users:** WebArchi has none today. The actor is the constant IRI `${baseIri}actor/local` (`apps/app-api/src/models/operations.ts:675`, `models/import.ts:188-190`, `templates.ts:406`), following decision H: single-user first, with an actor ID for provenance. OIDC, roles per model and authorisation in the app-api are iteration 20 of the development plan.
- **Documentation that names the token and goes stale after phase 1:**
  - `AGENTS.md:41`;
  - development agreements §2, lines 44 and 50-58 ("The mutation token stays on the server" and the routes table);
  - ADR-0014 (:115-120, `MUTATION_TOKEN_MISSING` as `503 WritesDisabled`);
  - `docs/testing.md` (:134, :185, :193, :339);
  - `apps/app-api/src/config.ts:16-21`;
  - `client.ts:179-183`;
  - `packages/semantic-install/src/cli.ts:8`.

## 3. What breaks per HD phase without preparation

- **HD phase 1 on `main`:**
  - The next `pnpm stack:* up` or `update` moves HD to it. The `semantic-install` service then fails on its first write, so the stack does not come up, and every app-api call answers `401`.
  - The daily CI run fails twice over: on authentication, and on the contract step, because HD's OpenAPI gains the bearer scheme and the deprecated header.
  - Updating the preview would take it down, which the agreements forbid.
- **HD phase 2:**
  - HD connects as `onedb_api` only when the compose files change `DB_USER`, and the role exists only when something creates it.
  - Existing volumes (the preview) do not run init scripts again.
- **HD phase 3:** no effect while WebArchi uses static client credentials.

## 4. Implementation plan

Principle: WebArchi sends the `Authorization` header before HD enforces it. An HD without phase 1 ignores the header, so W1 to W3 are compatible in both directions and must be on WebArchi `main` before HD merges phase 1. Each workset gets its own commit summary (`commit-summary-healthydata-auth-<workset>.md`).

### W1 `healthydata-client-credentials` (app-api, installer, client package)

- **Configuration:**
  - `apps/app-api/src/config.ts`: `HEALTHYDATA_CLIENT_ID` and `HEALTHYDATA_CLIENT_SECRET`.
  - `packages/semantic-install` (`cli.ts`, `cli-args.ts`): `HEALTHYDATA_INSTALL_CLIENT_ID` and `HEALTHYDATA_INSTALL_CLIENT_SECRET`.
  - Optional until HD phase 1 is live; without them no header is sent.
- **Header:** `packages/healthydata-client` adds `Authorization: Bearer <id>.<secret>` in one place, as an `openapi-fetch` middleware, so every route of the app-api and the installer carries it. `x-triple-mutation-token` keeps being sent while HD accepts it (one release).
- **`x-on-behalf-of`:** the app-api sends the actor IRI it writes into the provenance (decision 6.2).
- **Errors:** a `401` or `403` from HD becomes a clear app-api error naming the missing scope, never the secret. ADR-0014's mapping of `MUTATION_TOKEN_MISSING` to `503 WritesDisabled` is extended to a missing client credential.
- **ADR-0015 "Access to HealthyData":** the clients and their scopes, the end-user boundary (the app-api authorises, HD is never exposed), and the decisions of section 6. This satisfies the ADR's requirement on consumers.
- **Tests:** header present or absent; secrets absent from errors and logs; the right client per caller; the error mapping.

### W2 `healthydata-auth-stacks` (compose, `scripts/stack.mjs`, CI)

- **Smoke stack:** `AUTH_CLIENTS` with three clients:
  - `webarchi-app-api`: `triples:read`, `triples:write`, `triples:transaction`, `validation:read`;
  - `webarchi-installer`: all scopes;
  - `webarchi-smoke`: all scopes, for the test scripts only.

  The secrets are fixed values that are not secret, as the current smoke token is, documented in `docs/testing.md`.
- **Preview:** `scripts/stack.mjs` generates the three secrets and their hashes into `.cache/` as it generates the mutation token now. It passes `AUTH_CLIENTS` to HD and the secrets to the app-api and the installer. Nothing is written to the repository.
- **CI:** uses the smoke stack's values; no new repository secret.
- **Deprecation:** `TRIPLE_MUTATION_TOKEN` and `HEALTHYDATA_MUTATION_TOKEN` stay until HD removes them.

### W3 `healthydata-auth-test-scripts` (smoke suite, read smoke, storage measurement)

- `smoke-suite.mjs`, `read-smoke.mjs` and `measure-storage.mjs` send the `webarchi-smoke` header on their direct HD calls. `measure-storage.mjs` reads the credential where it now reads the token. `/health` and `/docs/openapi.json` stay without a header.
- New smoke steps, active once HD reports authentication:
  - `GET /triples` without a header answers `401`;
  - the `webarchi-app-api` client gets `403` on a shape insert and on `POST /validation/dataset`, and nothing is written.
- The full smoke and GUI suites run green with an app-api client without `shapes:write`. This proves that the app-api never writes shape triples, including HD's rule that a triple on an existing shape subject needs `shapes:write`.

### W4 `healthydata-auth-contract` (right after HD phase 1 merges)

- `pnpm healthydata:contract:update` and `pnpm generate:healthydata-client` against the HD that runs phase 1. The generated client drops the deprecated header parameter once HD removes it.
- To keep the daily CI from staying red, prepare the snapshot from HD's phase 1 pull request branch in advance and merge it on the day HD merges (decision 6.4).
- Update the documentation listed in section 2 that names the token.
- Update the preview with `pnpm stack:preview:update`. The data is kept and the dataset fingerprint is equal before and after.

### W5 `healthydata-db-roles` (after HD phase 2)

- The `healthydata-schema` service, which already runs as the owner on every start, also applies HD's `sql/OneDB API Role.sql` with `ONEDB_API_PASSWORD`. Existing volumes such as the preview then get the role on the next start without a manual step. This needs the HD script to be idempotent (`CREATE ROLE` guarded); to be asked of HD before phase 2 merges.
- The HD service gets `DB_USER: onedb_api` and `DB_SSL_MODE: disable`.
- `scripts/stack.mjs` generates the preview passwords into `.cache/` as in W2. The smoke stack keeps fixed values that are not secret.
- WebArchi has no other direct database access; the fingerprints use HTTP.

### W6 `end-user-authentication` (iteration 20)

- OIDC, roles per model and authorisation in the app-api, as planned. `x-on-behalf-of` then carries the OIDC subject instead of `actor/local`.
- Until then, the preview on the local network (`5273`) lets anyone on that network read and change models (finding D1).

## 5. Order relative to HealthyData

| Moment | HealthyData | WebArchi |
| --- | --- | --- |
| Now | Pull request #31 (ADR and plan) open | This note; the decisions of section 6 |
| Before HD phase 1 merges | Phase 1 in a pull request | W1, W2 and W3 on `main`; the header is sent and ignored. W4 prepared against the phase 1 branch. |
| HD phase 1 merges | `main` enforces | W4 merged the same day; stacks and CI stay green; the preview is updated with its data kept |
| HD removes the deprecated token | next release | The token variables and the header parameter go |
| HD phase 2 | runtime role, TLS mode, secrets | W5 |
| Iteration 20 | none | W6 |

Coordination: HD should merge phase 1 only once W1 to W3 are on WebArchi `main`, because the stacks and the daily CI follow HD `main` automatically. This belongs in HD's phase 1 pull request as a consumer dependency. Commenting there is a change to the HD repository process and needs the user's approval (`AGENTS.md`, changes to HealthyData).

## 6. Decisions to take (proposal first)

1. **Clients and scopes.** Proposal:
   - `webarchi-app-api` without `shapes:write` and without `validation:audit`;
   - `webarchi-installer` with all scopes;
   - `webarchi-smoke` for the test scripts.

   A leaked app-api secret then cannot change the ArchiMate model that every write is validated against. The installer is already a separate one-shot service, the "deployment pipeline" of the ADR. Alternative: one client with all scopes; simpler, against the purpose of the ADR.
2. **`x-on-behalf-of`.** Proposal: send the actor IRI of the provenance now (`actor/local`), so HD's audit line and WebArchi's provenance name the same actor; the OIDC subject replaces it in iteration 20. Alternative: send nothing until iteration 20.
3. **Preview secrets.** Proposal: generated by `scripts/stack.mjs` into `.cache/`, as the mutation token is now. Alternative: an `.env` file kept by hand.
4. **Contract snapshot timing.** Proposal: prepare W4 against HD's phase 1 branch and merge it the day HD merges. Alternative: accept one red daily CI run and regenerate afterwards.
5. **The preview on the local network until iteration 20.** Proposal: keep it, as the user asked on 2026-10-15, and record the risk in ADR-0015. Alternative: back to `127.0.0.1` until end users authenticate.

## 7. Findings

- **D1** The preview web is reachable on the local network (`5273`) without authentication of end users. Anyone on that network can read, change and delete models through the app-api. HD's ADR requires the application to authorise its end users; WebArchi does so only from iteration 20. See decision 6.5.
- **D2** The stacks and the daily CI follow HD `main` automatically. A merge of HD phase 1 reaches WebArchi on the next stack start or the next morning, without a WebArchi change. W1 to W3 therefore have to come first.
- **D3** ADR-0014 maps a missing token to `503 WritesDisabled`. With client credentials a missing credential concerns reads as well. W1 extends the mapping, so that a misconfigured app-api reports itself instead of failing per request.
- **D4** The `healthydata-schema` service runs the schema as the owner on every start. That already matches the ADR (schema by a migrator, not by the HD process) and makes it the natural place for the runtime role of phase 2.

## 8. Risks

- **Order:** if HD phase 1 merges before W1 to W3, the next stack start and the daily CI fail, and the preview cannot be updated. See section 5.
- **Shape detection:** HD treats a triple on an existing shape subject as a shape change. If the app-api ever writes one, it gets `403`. W3 proves with the full suites that it does not.
- **Contract:** the generated client follows HD's OpenAPI. The bearer scheme and the deprecation change the snapshot, and the removal of the header later changes the generated types. Both are handled in W4.
- **Secrets:** the preview gets three more secrets in `.cache/`. They stay ignored and never appear in commits, messages or logs.
