# Commit summary: the external review's fixes of the session that cannot be read (#580)

Refs #580, pull request #589. It builds on `commit-summary-580-review-fixes-3.md`.

## Scope

The external review of pull request #589 left two findings at `820bb8c` and a third at `e6c1e6b`, all P2 and all about a sign-out beside a change of the page. All three hold and are fixed.

## Findings and what changed

1. **The call for the end that goes out after the change had no limit.** The limit of a try was taken away for the wait and not given back. Every call for the end has its fifteen seconds now, and only the wait for the change has none (`apps/web/src/session/Leaving.tsx`, `askForTheEnd` in `session.ts`).
2. **A change of the own password that was answered during the sign-out brought the screens back,** and ended the tries. The new session of that change no longer takes the place of a sign-out that is under way: the sign-out waits for the change, and asks for the end of the new session. No other call puts a user in the session while one signs out: the two sign-ins are made from the sign-in screen.
3. **The rest of the answer to a change of the own password that came after the sign-out had ended brought the screens back.** A change counts as under way until the head of its answer, which carries the new session's cookie, so the end that is asked for after it ends that session. The page takes the answer into the session only while it has the same user signed in.

The page also forgets what an earlier try said once the app-api has answered.

## Tests

- `apps/web/test/signOut.test.tsx`, for Sign Out and Sign Out Everywhere: the second call for the end that gets no answer, a change of the password that is answered during the sign-out, and one whose answer ends after it. Each fails without its fix.

## Validation

- `pnpm check` passes: 6,806 tests, 2 skipped, and the 32 performance tests.
- Not run: the smoke suite and the GUI specs again, which run in the pull request's CI.
