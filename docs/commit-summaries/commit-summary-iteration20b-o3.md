# Commit summary: iteration 20b, workset O3, the mock provider in the smoke stack and the smoke suite's sign-in through it

## Scope

Issue #121, workset O3 of the refinement of iteration 20b (`docs/end-user-authentication-plan.md`, section 10.5): the mock OpenID Connect provider of workset O2 runs as a service of the smoke stack, the app-api of the smoke stack is configured for it, and the smoke suite signs in through it, as the browser would, with a cross-site callback. Built on workset O2 (#120, pull request #126), which is not merged yet: a stacked pull request.

Not included: the web's flows (workset O4, #122) and the preview's provider (workset O5, #123).

## Changes

### The service

- `packages/oidc-mock/src/service.ts`: the mock as a service, configured by its environment: `OIDC_MOCK_ISSUER` (where the browser reaches the authorization endpoint), `OIDC_MOCK_BACKEND_BASE` (where the client reaches the token endpoint and the keys, when that differs), `OIDC_MOCK_HOST` (every interface by default), `OIDC_MOCK_PORT` (3012), and the one client, `OIDC_MOCK_CLIENT_ID` with `OIDC_MOCK_CLIENT_SECRET`. An address is `http(s)://host[:port]` without a path; a missing or malformed setting stops the start. `src/serve.ts` is the entry (`node packages/oidc-mock/src/serve.ts`), stopping on SIGTERM and SIGINT.
- `infra/docker/oidc-mock/Dockerfile`: the image, built from the repository root as the app-api's is, Node 24 running the TypeScript sources directly. The refinement places the module under `infra/docker/oidc-mock/`; workset O2 made it the workspace package `packages/oidc-mock`, so that the app-api's tests import it, and this workset keeps it there with the Dockerfile under `infra/docker/oidc-mock/`.

### The smoke stack

- `infra/docker/docker-compose.test.yml`: the service `oidc-mock` on the new network `net-sso` (`10.231.10.0/24`, the free subnet of the repository's range), published on `127.0.0.1:3012`, with a health check on its discovery document; its issuer is `http://127.0.0.1:3012`, which the browser and the suites reach, and its backend `http://oidc-mock:3012`, which the app-api reaches (decision 10.7), so that the callback is cross-site (`127.0.0.1` against the web's `localhost`) as it is in life. The app-api joins `net-sso`, waits for the mock, and is configured for it: `WEBARCHI_OIDC_ISSUER`, `WEBARCHI_OIDC_DISCOVERY_URL` under the service's name, `WEBARCHI_OIDC_CLIENT_ID=webarchi-smoke-sso`, the client secret as the Compose secret `oidc_client_secret` from `WEBARCHI_OIDC_CLIENT_SECRET`, `WEBARCHI_OIDC_NAME=Mock provider`, `WEBARCHI_OIDC_PROVISION=none`, and `WEBARCHI_OIDC_ALLOW_HTTP=true`; the local login stays on.
- `scripts/lib/app-api-secrets.mjs`: the fixed, documented non-secrets `SMOKE_OIDC_ISSUER`, `SMOKE_OIDC_CLIENT_ID`, `SMOKE_OIDC_CLIENT_SECRET`, and `SMOKE_OIDC_NAME`; `scripts/stack.mjs` sets `WEBARCHI_OIDC_CLIENT_SECRET` for the smoke stack alone (the preview's provider comes with its credentials file in workset O5). The unit test keeps the constants equal to both services of the compose file, the published port included.
- `infra/docker/README.md`: the networks `net-mail` and `net-sso` in the table of the networks, which had `net-mail` missing since iteration 20c.

### The smoke suite

- `tests/integration/smoke-suite.mjs`: the step of the methods expects the provider `Mock provider` and no break-glass; the step of the identities links the provider's issuer, as any other is now refused (`400 UnknownIssuer`, which it checks). Four steps sign in through the mock as the browser does, with `fetch` and `redirect: 'manual'` (`signInThroughProvider`: the start through the web, the mock's authorization endpoint with the subject and the claims, and the callback through the web with the state cookie; no call carries the admin's session): the reader, with a linked identity, lands on the route it asked for with a session that `GET /api/session` reads as the reader's; an identity no user holds lands on `#/?sso=unlinked`, is listed under the attempts with its address, name, and verification, leaves the list when the admin links it to the editor, and then signs the editor in; a wrong state, a wrong nonce, and a callback without its cookie land on `#/?sso=failed`, after which the flow untouched still signs in; a user the admin disabled lands on `#/?sso=disabled`. Every identity is unlinked and the disabled user deleted again, so a run leaves the stack as it found it.
- CI runs the suite as before; the stack's start builds the image.

### Documentation

- `docs/testing.md`: the service among the stack's services with its port and endpoints, the row of single sign-on in the table of the non-secrets, the rows of the ways to sign in and of single sign-on in the table of the smoke steps, the public routes, and the sentence on the mock in the configuration of the app-api.

## Archi sources

None.

## Validation

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm depcruise`, `pnpm generate:check`: clean.
- `pnpm test`: 246 files, 2,788 tests passed (the service's settings and start, and the compose values kept equal to the fixed non-secrets).
- On a fresh smoke stack, in one `pnpm stack:session` from `stack:test:up` to `stack:test:down`, HealthyData `main` at 5cd8efb: the image of the mock built and its container healthy; `pnpm smoke:integration` 144 of 144 steps passed, the four new steps and the two changed ones included; `pnpm test:gui` 121 passed, unchanged on the stack with the mock.

## Limitations and follow-up

- The GUI flow through the mock provider comes with the web's screens (workset O4, #122); the GUI suite runs unchanged on the stack with the mock.
- The preview has no provider until workset O5 (#123).
