# Commit summary: the second review fix of workset O2 of iteration 20b, the limits of the provider sign-in

## Scope

A finding of the own review of workset O3 (pull request #127) that lies in workset O2 (pull request #126, issue #120): the limits on the starts and the callbacks of the sign-in through the provider.

## Changes

- **The limits** (`apps/app-api/src/routes/oidc.ts`): `STARTS_PER_CLIENT` from 20 to 100 per client address in fifteen minutes, for the starts and the callbacks alike. Twenty counted against the one address every host caller of the smoke stack shares, so a third smoke run within fifteen minutes would have answered 429 (the suite of O3 spends eight per run), and in life against an office that sends every user through one address, where the start of a day would have hit it. A start is stateless and cheap, and a callback costs one token request at the provider, which limits its own: a hundred keeps one abuser in check without touching either. The contract's description and `docs/testing.md` say a hundred; the tests count against the constant.

## Archi sources

None.

## Validation

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm generate:check` (the app-api client regenerated for the description): clean.
- The app-api's OIDC route tests pass against the constant.
- No stack run: the value of a limit changes no flow; the smoke suite of O3 runs against it.

## Limitations and follow-up

- None.
