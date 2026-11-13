# Commit summary: the second round of the external review of pull request #128

## Scope

The external reviewer's two findings on the second head of pull request #128 (worksets O2, #120, and O3, #121, landing on `main`). Both are fixed.

## The findings

1. **"Validate callback state before spending it"** (P2): fixed. The callback compared the query's state with the cookie's only inside the token exchange, after the state had been spent; a cross-site top-level GET to the callback with a made-up state, on which the `SameSite=Lax` cookie travels too, spent and cleared the state of a sign-in under way and so ended it. The callback now compares the query's state with the signed cookie's before anything is spent or cleared, and on a mismatch returns to the sign-in screen with the cookie kept, so that the provider's own return still signs in. The test tampers with the state and then completes the genuine callback; the provider's refusal in the test carries the request's state, as OAuth 2.0 has it.
2. **"Document the actual start limit"** (P3): fixed. The start route's description said twenty starts per client address where the limit has been a hundred since the first review fix; the description and the generated client say a hundred.

## Archi sources

None.

## Validation

- `pnpm typecheck`, the lint of the changed files, `pnpm format:check`, `pnpm generate:check` (the app-api client regenerated for the description): clean.
- The app-api's test suite passes (704 tests), with the wrong-state test extended by the genuine return after the tampered one, and the provider's refusal carrying the state.
- No stack run: the smoke suite's wrong-state step keeps passing by the same answer; CI runs it on the pull request.

## Limitations and follow-up

- None.
