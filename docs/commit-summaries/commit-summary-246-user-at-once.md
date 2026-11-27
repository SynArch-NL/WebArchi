# Commit summary: a missed user is looked up once for requests that arrive together (#246)

## Scope

Issue #246, workset F2 of the performance plan (`docs/performance-plan.md`, section 4.7). The branch is `perf/246-user-at-once` from `main` at `31ebbdb`.

The authentication keeps a signed-in user for 30 s (`USER_CACHE_SECONDS`). Once that time has passed, a request reads the user from HealthyData and then the user's credential. Before this change, requests that arrived together each read them again, and a lookup that was under way when the instance's own write forgot the user could put the user of before the write back for another 30 s.

## Changes

- **The authentication's cache of users** (`apps/app-api/src/access/authentication.ts`):
  - requests for the same user that arrive together share the lookup under way;
  - a user is kept for `USER_CACHE_SECONDS` from when it was asked for, as before;
  - `forget`, which the instance's own writes of a user call once they succeeded, sets the lookups under way aside: their answers are not kept, and a request after it asks again. This is the rule of the kept roles for a lookup under way (F1, #245); unlike the roles, a write that failed forgets nothing, as before.
- **ADR-0016** says that the user record is looked up once for requests that arrive together, and that a lookup under way when the user is forgotten keeps nothing.
- **The performance plan**, section 4.7, records how F2 was built and measured.

No Archi source is involved.

### Deviation from the issue

The issue and the plan's row of F2 expected the user and the credential to be read at once, one round trip per miss. They are still read one after the other: the measurement below shows that reading them at once made a miss slower. Read at once, the second read needed a second connection of HealthyData to PostgreSQL, and that costs more than the round trip it saves. (Corrected with #249: this summary first named a connection of the app-api to HealthyData as the cause. #249 measured that the app-api keeps its connections open for about 70 s, while HealthyData's pool closes an idle connection to PostgreSQL after 10 s.) The acceptance criterion "a miss costs one round trip" is therefore not met, on purpose; the rest of the issue is.

## Measurement

A script signs in on a fresh smoke stack and reads the Layered View of Archisurance (`GET /api/models/demo-archisurance/views/4056`) every 1.5 s for 95 s, so that the connections to HealthyData stay open. Each read is sorted by its HealthyData calls (`Server-Timing`):

- 10: everything kept;
- 11: the role asked again;
- 12: the user asked again;
- 13: both.

Then it waits 31 s three times and sends a burst of four of those reads at once. The figures are the medians of the time in HealthyData (the union of the calls' intervals).

| | `main` | The user and credential read at once (not kept) | This change |
| --- | --- | --- | --- |
| Everything kept (10 calls) | 31.5 ms | 31.5 ms | 31.3 ms |
| The user asked again (12 calls) | 33.1 ms (34 in a second run) | 51 ms | 32.6 ms |
| A burst of four reads after 31 s | 49 calls (12 or 13 each), 100 to 141 ms | — | 43 calls (13, then 10 three times), 108 to 132 ms |

A missed user costs about 2 ms with open connections, and the shared lookup saves six HealthyData calls per burst of four, in the same time. The script is not part of the repository.

## Tests

`apps/app-api/test/user-cache.test.ts` is new:

- requests for the same user that arrive together share one lookup, and the user is kept afterwards. Without the shared lookup the test fails;
- a user is kept for `USER_CACHE_SECONDS` from when it was asked for, and asked again after it;
- a lookup under way when the user is forgotten keeps nothing. A lookup that began after the change answers first, then the one of before answers with the old user. The session that the change ended holds no longer. Without the generation, or without setting the lookup under way aside, the test fails.

## Validation

- `pnpm check` passed: 3234 unit tests, with 1 skipped, and the performance tests.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`:
  - the measurement above, on `main` and on this branch;
  - `pnpm smoke:integration`: 152 of 152 steps passed;
  - `pnpm test:gui --trace off access read-only admin-users touch-shell-account`: 14 passed.

## Known limitations

- A user changed through another instance of the app-api is kept for at most `USER_CACHE_SECONDS` there, as before (ADR-0016). One instance runs.
