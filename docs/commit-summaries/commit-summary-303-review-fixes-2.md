# Commit summary: the second review's fix of the security headers at the edge of the web (#303)

## Scope

The agent's second review of pull request #578 looked at the fixes of the first one (`a7d8f63`). It left one finding, fixed here. No code changes.

## The finding

- **The README said that a hundred people behind one address can all sign in with a code within some twenty seconds** (P3). That is what the web's rate lets through. The app-api mails at most twenty codes per client in fifteen minutes and takes at most a hundred starts through a provider, so `infra/docker/README.md` names these beside the rate. The first round's summary used the same words and is corrected.

## Validation

- `pnpm docs:check` and the format check pass. The full check and the smoke run of the first round (`commit-summary-303-review-fixes.md`, Trilibre `0c7ab0c`) hold, as only documents change.
- Not run: the smoke suite, which runs in the pull request's CI.

## Follow-up

- None from this round. The first round's follow-up is #580.
