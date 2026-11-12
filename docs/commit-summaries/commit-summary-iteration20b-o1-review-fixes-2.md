# Commit summary: the external review's findings on workset O1 of iteration 20b

## Scope

The external review of pull request #125 (issue #119) had three findings, one P1 and two P2; all three are fixed in this commit, none is refuted.

## Changes

- **The break-glass needs an enabled admin** (P1, `apps/app-api/src/routes/session.ts`): with the local login off, the first admin's address opens the password and the code only while an enabled admin holds it; the bootstrap leaves the address on a user it did not make an admin, and an admin can demote the account, after which the address is refused with `403 LocalLoginOff` like any other, and no code is mailed to it. The address alone still decides before any lookup for every other address, so nothing is told of who exists.
- **The contract says so** (P2): the descriptions of `POST /api/session/code` and `/code/verify` name the conditional `403 LocalLoginOff`; the OpenAPI document and the generated client are regenerated.
- **A plain-HTTP issuer only with the allowance** (P2, `apps/app-api/src/routes/users.ts`): `checkedIssuer` takes `http:` only where `WEBARCHI_OIDC_ALLOW_HTTP` is set, which the server and the test harness pass on; without a provider configured an `http:` issuer is refused as before a provider existed.
- **Tests:** the break-glass address held by a user who is not an admin is refused on all three routes and gets no code; an `http:` issuer is refused without the allowance and taken with it.

## Archi sources

None.

## Validation

- The app-api's tests (688), `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, and `pnpm generate:check` pass.
- On the `webarchi-smoke` stack, rebuilt from clean in one stack session with HealthyData `main` `5cd8efb`: `pnpm smoke:integration`, recorded in the pull request.

## Limitations and follow-up

- None beyond those of the first commit summary.
