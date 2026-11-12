# Commit summary: the app-api knows external identities and tells the web its sign-in methods

## Scope

Issue #119, workset O1 of iteration 20b (`docs/end-user-authentication-plan.md`, section 10), on the branch `feat/119-identities-and-methods` from `main` at `65c9ef3`: the configuration of the provider and the local login, the external identities in the access store with their routes for admins, and `GET /api/session/methods`. Nothing signs in through a provider yet (O2), and the web shows nothing new (O4).

## Changes

- **Configuration** (`apps/app-api/src/config.ts`): `oidc` from `WEBARCHI_OIDC_ISSUER` (`https:`, no query or fragment), `WEBARCHI_OIDC_CLIENT_ID`, `WEBARCHI_OIDC_CLIENT_SECRET_FILE`, `WEBARCHI_OIDC_DISCOVERY_URL` (the issuer's well-known document by default, decision 10.7), `WEBARCHI_OIDC_NAME`, `WEBARCHI_OIDC_PROVISION` (`none`, `user`, `disabled`), and `WEBARCHI_OIDC_ALLOW_HTTP` (plain HTTP for the smoke stack's mock only); `localLogin` from `WEBARCHI_LOCAL_LOGIN`, `false` refused without a provider. A setting without the issuer is refused, the secret file excepted, as a stack mounts its secret always; an issuer without the client ID or the secret file is refused.
- **The store** (`apps/app-api/src/access/store.ts`): `ExternalIdentity` as the vocabulary holds it (`acc:issuer`, `acc:subject`, `acc:linkedAt`, `acc:linkedBy`, `acc:user`, at `<user>/identity/<n>`, numbered from 0 per user); `identitiesOf`, `userByIdentity` (the issuer and the subject as literals, the user that is not deleted), `linkIdentity` under the registry's lock with `IdentityTaken` for an identity a user that is not deleted holds, also the same user, and `UserNotFound` for a tombstone, and `unlinkIdentity` with `IdentityNotFound`; a deleted user's identities go with the user, so the identity is free again. The codes in `access-error.ts` and their statuses (409, 404) in `route-guards.ts`.
- **The routes** (`apps/app-api/src/routes/users.ts`): for admins, `GET /api/users/:userId/identities`, `POST /api/users/:userId/identities` (201, 409 `IdentityTaken`, 404), and `DELETE /api/users/:userId/identities/:index` (204, 404), each logging who did what; the OpenAPI document and the generated client follow.
- **`GET /api/session/methods`** (`apps/app-api/src/routes/session.ts`), public like the sign-in routes: `password` (the local login), `code` (the local login with mail), and `provider` (its name, or null); the server passes the configuration, the test harness its options.
- **Tests:** the configuration (the defaults, the well-known document, plain HTTP with and without the allowance, the refusals); the store (the numbering, the lookup by identity, the uniqueness among users that are not deleted, the deletion with the user); the routes (an admin links, lists, and unlinks, a user is refused, the refusals); the methods route with and without mail and with a provider. The smoke suite: the methods as anyone, and the admin linking an identity to the reader that the editor cannot take, listing it, and unlinking it; the 401/403 matrix covers the new routes from the OpenAPI document.
- **Docs:** `docs/testing.md` names the settings and the routes.

## Archi sources

None; Archi has no users.

## Validation

- `pnpm test`: 2,758 tests pass (the app-api's 683 among them, with the new ones of the configuration, the store, the user routes, the session routes, and the route table); `pnpm test:performance` 10; `pnpm generate:check` (the OpenAPI document and the generated client regenerated and committed), `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, and `pnpm depcruise` pass.
- On the `webarchi-smoke` stack, rebuilt from clean in one stack session (`pnpm stack:session`) and taken down afterwards, with HealthyData `main` `5cd8efb` (`pnpm healthydata:check`): `pnpm smoke:integration` 140 of 140 steps, the two new ones among them; the 401/403 matrix covers the three identity routes and the methods route from the OpenAPI document. A first run failed the unlink step on the suite's own request, a delete with a JSON content type and no body, which the app-api refuses; the step sends none now.
- Not run: `pnpm test:gui`, as the web changes only in its generated client types; CI runs it. No preview rollout yet: nothing a user sees changes until O4, and the preview's configuration comes with O5.

## Limitations and follow-up

- The identities are linked by an admin with the issuer and the subject typed; the attempts that an admin links from, and the sign-in itself, come with O2 (#120), the mock provider with O3 (#121), the screens with O4 (#122).
- An identity's index is the highest in use plus one, so an index can be reused after the highest was unlinked; the IRI then names a new identity, as the credential's IRI names a new credential after a reset.
