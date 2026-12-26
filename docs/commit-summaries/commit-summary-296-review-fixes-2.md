# Commit summary: the second round of review fixes of the limits on signing in (#296)

Refs #296, pull request #581. It builds on `docs/commit-summaries/commit-summary-296-review-fixes.md`.

## Scope

The findings of the agent's second review of pull request #581, of the fixes of the first: eight findings (one P2, seven P3), and no candidate refuted. All eight are fixed: three with tests, one in two names, one in the code of a count, and three in texts. No limit and no answer of the app-api changes.

## Findings and what changed

- **A sign-in that succeeds forgets the failures of its pair** (P2). A route test holds it, for the sign-in by password and the one by code (`apps/app-api/test/session-limits.test.ts`).
- **An attempt that is refused for another reason counts nowhere** (P3). A route test makes seven attempts in a row for each of the three: `403 LocalLoginOff` by password and by code, and `503 NoUsers` (the same file).
- **The five tries of a client at one code count an IPv6 network of 48 bits as one client** (P3). A route test holds it, with every wrong entry from another address of the network (`apps/app-api/test/strangers-attempts.test.ts`).
- **The code scan took an address for a password** (P3). The scan goes by names. The test helper that builds an attempt with a password is called `signIn` (`apps/app-api/test/rate-limit.test.ts`): what reaches the HMAC of `addressPlace` is an e-mail address. A second name fed the same rule: the limit on the wrong current passwords that end a user's sessions, whose window moves the clock of the tests, and the clock is in the HMAC of a session token. It is called `SESSIONS_END_LIMIT` (`rate-limit.ts`).
- **The memory of the two counts per address** (P3). A count copies the times that it keeps, so that the array has no spare room after an attempt that adds nothing (`createWindowCount`, `apps/app-api/src/access/rate-limit.ts`). ADR-0017 gives the numbers measured with it.
- **What the keys of the other counts stand for** (P3). ADR-0017 and the comment of `KEYS_KEPT` name the counts by a stored user too, those of the verification mails and of the password changes, and why nobody makes up such a key.
- **What it takes to find addresses that share a place** (P3). ADR-0017 and the comments of `rate-limit.ts` say what it costs and what it gives, instead of that it cannot be done.
- **What the operator is told when the break-glass cannot be read** (P3). The message of `clear-limits` says to try again, and names the update for a break-glass that is on, which is when an update starts another app-api for certain (`scripts/lib/clear-limits.mjs`).

In `docs/commit-summaries/commit-summary-296-review-fixes.md` the scope and the section "Also changed" are shorter: they state the rules that hold, whose details are in ADR-0017.

## Comparable places checked

- **The other calls of `duringAttempt`:** the change of a password has its route tests for a success and for a refusal of the user's own count.
- **The other clients by address:** the sign-ins, the request for a code, the change of a password, and single sign-on have a test with an IPv6 network each.
- **The other texts on `clear-limits`:** `docs/testing.md` and ADR-0017 promise what the update clears for a break-glass that is on only.

## Archi

Nothing ported.

## Validation

- `pnpm check`: passed, 402 test files with 6,114 tests passed and 2 skipped, and the 32 performance tests.
- **Seven mutations,** each caught by a test: a success by password, and one by code, that is not told to the limits; each of the three refusals counted as a failure; the tries at a code by the whole address; and the message of `clear-limits` with a promise for every update.
- **The memory of the counts,** measured after garbage collection with every place in use: 10 MB with one time in each, 38 MB with fifty requests, and 59 to 64 MB with a hundred failures; the same after three more attempts at each place that add nothing. No test holds it, as the spare room of an array shows in the memory alone.
- Not run: the smoke suite, which runs in the pull request's CI, with the GUI suite. The first round's runs on a smoke stack, with Trilibre at `main`, `0c7ab0c`, are in its summary; since then no route, contract, or setting has changed.

## Known limitations and follow-up

- What a flood, and five or more clients together, can still do is in ADR-0017.
- The web's nginx has no rate per client on `main` yet; it is to count an IPv6 client by the same 48 bits once pull request #578 is merged.
