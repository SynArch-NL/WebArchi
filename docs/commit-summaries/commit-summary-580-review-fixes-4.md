# Commit summary: the external review's fixes of the session that cannot be read (#580)

Refs #580, pull request #589. It builds on `commit-summary-580-review-fixes-3.md`.

## Scope

The external review of pull request #589 at `820bb8c` left two findings, both P2 and both about a sign-out that waits for a change of the page. Both hold and are fixed.

## Findings and what changed

1. **The call for the end that goes out after the change had no limit.** The limit of a try was taken away for the wait and not given back. Every call for the end has its fifteen seconds now, and only the wait for the change has none (`apps/web/src/session/Leaving.tsx`, `askForTheEnd` in `session.ts`).
2. **A change of the own password that was answered during the sign-out brought the screens back,** and ended the tries. The new session of that change no longer takes the place of a sign-out that is under way: the sign-out waits for the change, and asks for the end of the new session. No other call puts a user in the session while one signs out: the two sign-ins are made from the sign-in screen.

The page also forgets what an earlier try said once the app-api has answered.

## Tests

- `apps/web/test/signOut.test.tsx`, for Sign Out and Sign Out Everywhere: the second call for the end that gets no answer, and a change of the password that is answered during the sign-out. Each fails without its fix.

## Validation

- `pnpm check` passes: 6,804 tests, 2 skipped, and the 32 performance tests.
- Not run: the smoke suite and the GUI specs again, which run in the pull request's CI.
