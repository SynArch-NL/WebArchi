# Commit summary: the third round of the external review of pull request #128

## Scope

The external reviewer's two findings on the third head of pull request #128 (worksets O2, #120, and O3, #121, landing on `main`). Both are fixed.

## The findings

1. **"Reject insecure public callback URLs"** (P2): fixed. With a provider, `WEBARCHI_PUBLIC_WEB_URL` must be `https://`, or `http://` only with `WEBARCHI_OIDC_ALLOW_HTTP=true` (a development web beside the mock): the callback under it carries the code and sets the session cookie, which a browser keeps over https alone, so a plain-http address would have made every sign-in through the provider end unauthenticated. The configuration test covers the refusal and the allowance.
2. **"Validate callbacks before charging the client limit"** (P2): fixed. The callback counted against the limit per client address before it read the state cookie, so a page could send forged cross-site requests from a victim's browser and exhaust the allowance of that address, an office behind one address included. The limit now counts a callback only once the cookie is present and its state equals the query's, before the state is spent, so a forged request charges nobody and a refused one keeps its state. The route test sends forged callbacks that do not count and genuine ones that do, with the harness's limit lowered for it; the contract and `docs/testing.md` say so.

## Archi sources

None.

## Validation

- `pnpm typecheck`, the lint of the changed files, `pnpm format:check`, `pnpm generate:check` (the app-api client regenerated for the callback's description): clean.
- The app-api's test suite passes (705 tests), with the configuration's refusal and allowance of a plain-http web address, and the callback limit counting genuine callbacks alone.
- No stack run: the smoke suite's refusals keep their answers; CI runs it on the pull request.

## Limitations and follow-up

- None.
