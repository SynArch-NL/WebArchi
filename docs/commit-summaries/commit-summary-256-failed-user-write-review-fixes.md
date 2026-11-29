# Commit summary: the review fixes of the hold of the kept users (#256)

## Scope

The fixes for the agent's own review of pull request #257 (issue #256). It was a full review at high effort, and a second pass tried to refute each finding. Four findings survived: two are fixed, two stay with their reason. Four were refuted:

- the wall clock of the hold;
- listeners that are not isolated from each other;
- a helper shared with the kept roles;
- listeners that cannot be removed.

## Findings and changes

- **The hold could end up to a second early** (`apps/app-api/src/access/authentication.ts`). The authentication's clock counts whole seconds, rounded down, and a lookup was kept from the second the hold ended. A write that failed late in a second was therefore held for up to a second less than its time limit. The hold now counts one second more. The test of the hold checks that nothing is kept 120 s after the failure's second, and that users are kept a second later. Without the extra second, it fails.
- **`unlinkIdentity` was missing from the table of failed writes** (`apps/app-api/test/user-cache.test.ts`). It writes through `registry.change` too. The table now has it, and the commit summary of #256 lists it among the writes through the queue. Without the authentication's listener, all eleven tests of failed writes fail.
- **Every failed write holds every user, also when its outcome is known.** Stays. The queue tells only that a write failed. No error says reliably that its outcome is known: `StorageUnavailable` covers a call that timed out as well as a change that wrote nothing. The kept roles make the same choice (F1, #245, with its test of a refused write that holds). Within the hold, a request reads its user from HealthyData, about 2 ms with open connections (#246). Writes that fail are rare.
- **A known limitation without its reason.** The limitation of #256's commit summary is meant to stay, for the reason above. It is therefore no work, and has no issue.

Refuted, not fixed:

- **The hold runs on the wall clock in seconds,** while the kept roles use a monotonic clock. The authentication's cache already runs on that clock, for the 30 s of a kept user and for the sessions' expiry. A server that keeps its time by NTP slews it rather than stepping it.
- **The listeners are not isolated from each other.** Neither `roles.hold` nor the authentication's listener can throw: they clear maps and take a maximum.
- **The hold duplicates the one of `role-cache.ts`.** The two caches forget differently and run on different clocks. A shared helper is a refactoring beyond #256.
- **A listener cannot be removed.** One authentication is made per access data, in the server and in each app of the tests.

No Archi source is involved.

## Validation

- `pnpm check` passed: 3248 unit tests, with 1 skipped, and the performance tests.
- The smoke suite and the GUI flows were not run again for this commit. The change is internal to the cache: one second more of the hold after a failed write, and one more test. The first commit's stack runs, HealthyData at `origin/main` `f6071c6`, stand, and CI runs the full smoke suite on the pull request.
