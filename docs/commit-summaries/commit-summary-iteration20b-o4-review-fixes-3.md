# Commit summary: the second round of the external review of workset O4 (pull request #129)

## Scope

The external reviewer's one finding on the third head of pull request #129 (issue #122). Fixed.

## The finding

**"Avoid locking required-change users out of SSO"** (P1): with the local login off, a user with a password that must change (a user an admin made with a password, later linked to the provider) who signed in through the provider was held before the forced password dialog, whose only way out, the password change, the first review fix had made refuse with `403 LocalLoginOff`. A required password change now binds only a user whom the password takes: the local login's reach (`localLoginTakes`, `breakGlassHolds`, `localLoginOf`) moved from the session routes to `access/local-login.ts`, the authentication takes the methods and reports no requirement for a user the password does not take, so `GET /api/session` answers `mustChangePassword: false` and every route serves them; the first admin, whom the break-glass takes, keeps the requirement. The session route test makes a second admin with a password that must change, signs them in as the provider would, and sees no requirement and the models served.

## Archi sources

None.

## Validation

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm generate:check`, `pnpm depcruise`: clean.
- The app-api's test suite passes (708 tests), with the second admin's session without the requirement and the models served.
- No stack run: the smoke stack keeps the local login on, where nothing changes; CI runs it on the pull request.

## Limitations and follow-up

- None.
