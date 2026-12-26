# Commit summary: the limits on signing in count per address and client, and a code has eight digits (#296)

## Scope

Issue #296, a finding of the quality review 2026-12 (#333): what the limits on signing in protect, and the strength of a one-time code. The owner chose option 3 on 2026-12-25. Failed attempts and requests for a code count per pair of e-mail address and client, under ceilings; a code is stronger; the wrong codes of a client have a ceiling of a day; and the host has a way to clear the counts. The password change takes the same rule, as the issue's first comment asks. The issue left the numbers to the work; [ADR-0017](../adr/0017-email-login-and-one-time-codes.md), "The limits on signing in", has them with their reasons, the chance of a guess, and what a stranger can still do.

## Changes

### The app-api

- **`apps/app-api/src/access/rate-limit.ts`:** every limit is now one mechanism, a count per key in a sliding window with the attempts under way beside it (`createWindowCount`), and each keeps at most 10,000 keys. `createSignInLimiter` counts failed attempts per pair, per client, and per address, and wrong codes per client and day. `createCodeRequestLimiter` does the same for the requests for a code, and counts a refused one nowhere. The numbers are three tables of constants, from which the contract's descriptions take them.
- **`apps/app-api/src/access/client-address.ts`** (new): the client as the limits count it, an IPv4 address or the first 64 bits of an IPv6 one.
- **`apps/app-api/src/access/codes.ts`:** eight digits; five wrong entries per client and twenty-five in all, so that a stranger's entries do not void the user's code.
- **`apps/app-api/src/routes/session.ts`:** the three sign-in routes and the password change use them. The contract takes six to eight digits, so that a code mailed before an update answers `401 InvalidCode`. The descriptions say what every limit does. The count of a user's wrong current passwords (#297) is as it was, whatever clients they come from.
- **`apps/app-api/src/routes/oidc.ts`:** the limits on the starts and returns of single sign-on count the client in the same way.

### The web

- **`apps/web/src/session/LoginScreen.tsx`**, the one sign-in screen of both shells: a code is taken with its digits grouped or not. One that has not eight digits gets a message of its own and is not sent. After too many attempts the screen tells the wait that the app-api names, which can be a day now, where it always said a minute.
- `packages/app-api-client`: `AppApiError` holds the seconds of `Retry-After`. `packages/texts`: three texts.

### The host

- **`pnpm stack:<preview|prod|demo|test>:clear-limits`** (`scripts/stack.mjs`, `scripts/lib/clear-limits.mjs`) restarts the app-api alone and waits until it serves again.

### Tests

- New: `apps/app-api/test/strangers-attempts.test.ts` (what a stranger's attempts leave alone, the wrong codes of a day, a code of the earlier length, and the client behind a proxy that is trusted or not), `client-address.test.ts`, and `scripts/lib/clear-limits.test.mjs`. Its first four tests failed on the code before the change.
- `rate-limit.test.ts` and `codes.test.ts` are rewritten for the new counts. `session-limits.test.ts` keeps its cases; the ones that needed the address's count emptied by a failure at the sign-in now send the parallel changes from a client each, which is what the user's own count is for.
- The smoke suite: another client still reaches an address that refuses the first one, and a new step clears the limits with the command and finds a session from before still valid. Its floor of passed steps is 155.
- The readers of a code in a mail (`apps/app-api/test/mail-codes.ts`, `scripts/lib/mailpit.mjs`, `tests/gui/mailpit.ts`) read eight digits.

### Documents

- ADR-0017 (the decision, the numbers, the chance of a guess, the shared address, what was not chosen), a sentence in ADR-0016, the index of the ADRs, and the authentication plan: its limits, and decisions 9.2 to 9.12, of which 9.3 and 9.10 are changed and the others confirmed with the approval of the pull request.
- `docs/testing.md` (the command, the smoke steps) and `infra/docker/README.md` (an installation where every client shares one address).

## Comparable places checked

- **Other limits per client:** the starts and returns of single sign-on, changed above. The event streams are limited per signed-in user, and the attempts of unknown identities by their number.
- **Other maps that a stranger can fill:** the codes hold one entry per user, each with the tries of at most twenty-five clients. The limits of single sign-on have the bound of 10,000 keys now too.
- **Both shells:** they share the sign-in screen. The dialog for a password change shows the app-api's message for a `429`, as before.

## Validation

- `pnpm check`: passed, 402 test files with 6,075 tests passed and 2 skipped, and the 32 performance tests.
- The smoke suite on a fresh smoke stack with Trilibre at `main`, `0c7ab0c`: 171 of 171 steps passed, the restart by `clear-limits` among them, which took 2 s. The GUI flows of the session, the account in the touch shell, single sign-on, and the administration of users: 17 tests passed. The rest of the GUI suite was not run locally; CI runs it.
- An earlier run passed every step but the new one. The step waited for the restart with a synchronous call, so the suite did not see its own kept connections close, and its next call went out on a closed one. The step waits asynchronously now.
- Twenty-two mutations, each caught by a test. In the limits: a pair that ignores the client; no ceiling per address on the failures or on the requests; wrong codes of the day not counted, or passwords counted as such; a success that forgets the address's failures, or none; keys without a bound; attempts under way not counted; and a refused request counted. In the codes: no tries per client, no tries in all, and six digits. In the routes: an IPv6 client by its whole address, for the sign-in and for the starts and returns of single sign-on; one client for every password change; a code counted as a password; and a contract of eight digits only. In the web and the scripts: any code sent, always a minute told, and a failed restart that passes.
- Not run: `clear-limits` on the preview, the production stack, and the demo. Its unit tests run it for the four stacks with a stand-in for Docker, up to the restart, which the stand-in refuses; the wait after it ran on the smoke stack alone, for real. The preview was not updated from this branch.

## Known limitations and follow-up

- What five or more clients together can do to an address, and an installation whose clients share one address, are in ADR-0017 with what bounds them.
- A page of the web that was opened before an update takes six digits only until it is loaded again.
- The counts and the codes are in the memory of one app-api; several instances need a shared store (iteration 22).
