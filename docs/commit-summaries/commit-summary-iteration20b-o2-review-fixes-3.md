# Commit summary: the external review of the landing of worksets O2 and O3 (pull request #128)

## Scope

The external reviewer's three findings on pull request #128, which brings worksets O2 (#120) and O3 (#121) to `main`. Two are fixed here; one is refuted and stays, with the reason in the thread and in the contract.

## The findings

1. **"Move state-changing callbacks off GET"** (P1): refuted. The callback is a GET because the provider's redirect with `response_mode=query` is one, and only on a top-level GET does the `SameSite=Lax` state cookie travel; `form_post` would make the callback a cross-site POST, on which the cookie stays behind, so the state and the nonce could not be checked unless the cookie became `SameSite=None`, a weaker protection. The rule of `AGENTS.md` that GET routes have no side effects keeps the reads of a model idempotent and cacheable; a sign-in is no read, and the callback's effects are bound to the one-time signed state, the nonce, and the PKCE verifier, so a replayed or forged request does nothing, as the tests of a wrong state, a spent state, and a wrong nonce show. The route's description now says so.
2. **"Create disabled provisioned users atomically"** (P1): fixed. `NewUser` takes `enabled` (true by default), and the store writes the user's state with the user and its identity in one change; the callback passes `enabled: false` under `disabled` and no longer disables the user afterwards, so there is no moment at which it could sign in and no second write that could fail. The route test refuses any later `setEnabled`; the store test reads the user back disabled.
3. **"Remove attempts after automatic provisioning"** (P2): fixed. After the provisioning the attempt kept earlier for the identity (no address then, or one in use, or under `none` before a change of the mode) is taken off the list. The route test records one first and sees it gone.

## Archi sources

None.

## Validation

- `pnpm typecheck`, the lint of the changed files, `pnpm format:check`, `pnpm generate:check` (the app-api client regenerated for the callback's description): clean.
- The app-api's test suite passes, with the three tests added or extended (the store's disabled user, the provisioning in one change without a later `setEnabled`, the settled attempt).
- No stack run: the smoke suite exercises provisioning `none`, which this does not change; CI runs it on the pull request.

## Limitations and follow-up

- None.
