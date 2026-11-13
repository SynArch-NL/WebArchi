# Commit summary: the external review of workset O4 (pull request #129)

## Scope

The external reviewer's one finding on the second head of pull request #129 (issue #122). Fixed.

## The finding

**"Expire attempts before trusting their claims"** (P2): `peek` answered an attempt without pruning the expired ones, so an admin who kept the attempts screen open past the hour could make a user from a stale entry whose old `email_verified` claim still vouched for the address. `peek` now takes the time and prunes first, as `list` does: an attempt past its hour vouches for nothing. The store test peeks past the time; the route test records an attempt an hour and a second old and sees the user unverified.

## Archi sources

None.

## Validation

- `pnpm typecheck`, the lint of the changed files, `pnpm format:check`, `pnpm generate:check`: clean.
- The app-api's test suite passes (708 tests), with the store's and the route's cases of an expired attempt.
- No stack run: the smoke suite makes no user from an attempt; CI runs it on the pull request.

## Limitations and follow-up

- None.
