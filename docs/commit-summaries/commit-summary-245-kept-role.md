# Commit summary: a user's role on a model is looked up once and kept for a few seconds (#245)

## Scope

Issue #245, workset F1 of the performance plan (`docs/performance-plan.md`, section 4.7), with the points of the plan's review on grants. #75 is split into #245 to #249, one issue per pull request; the plan's section 4.7 says so. The branch is `perf/245-kept-role` from `main` at `9e5e9fc`.

Every request to a model's routes looked up the user's role on the model in HealthyData: one call and one round trip per request.

## Changes

- **The kept roles** (`apps/app-api/src/access/role-cache.ts`):
  - requests that arrive together share one lookup, and the answer is kept for 5 s (`ROLE_KEPT_MS`, within the 5 to 10 s of decision 4: the shortest wait for a grant withdrawn elsewhere);
  - `forget` drops every kept role and sets the lookups under way aside. Their answers are not kept, and a request after it asks again, so a withdrawn grant never comes back;
  - a failed lookup is not kept, and at most 10,000 roles are kept, the oldest going first.
- **What forgets them:**
  - every write of users and grants, whether it succeeded or failed: the queue of the access data calls `afterEach` after each (`registry.ts`). That covers giving, changing, and taking a grant, the clean-up and the adoption of grants, and the takeover of a deleted user's grants;
  - the deletion of a model or a template, whose grants go with it outside that queue: `createAccessData` gives the editor and the templates `changes` whose announcement of a deletion forgets the kept roles first.
- **The wiring** (`apps/app-api/src/access/access-data.ts`):
  - `createAccessData` makes the kept roles beside the stores, and the server's authorization asks them (`server.ts`);
  - the app of the tests (`apps/app-api/test/operations-app.ts`) now makes its access data with `createAccessData` too, so every route test runs with the queue and the kept roles as the server does.
- **ADR-0016** records that a grant withdrawn through another instance holds for at most the 5 s. One instance runs.

No Archi source is involved.

## Measurement

`pnpm measure:drag`, S1 (seven drags of one object in the Layered View of Archisurance), on `main` and on this branch, each on a fresh smoke stack:

| | Before | After |
| --- | --- | --- |
| The read of the view after a drag | 11 HealthyData calls, 49 ms | 10 calls, 43 ms |
| The write of the drag | 6 calls, 122 ms | 5 calls, 119 ms; 6 when the role was not looked up within the 5 s before |

## Tests

- `apps/app-api/test/role-cache.test.ts` (new):
  - requests that arrive together share one lookup;
  - a role is kept for `ROLE_KEPT_MS` and asked again after it;
  - a lookup under way when the roles are forgotten keeps nothing, and a request after it does not share it: the withdrawn grant does not come back;
  - a failed lookup is not kept, and the oldest roles go first beyond `ROLES_KEPT`;
  - over HealthyData in memory, with the access data as the server makes it: giving, changing, and taking a grant, the takeover of a deleted user's grants, the adoption of the models without an owner, and the clean-up of the orphans each change the role at once.
- `apps/app-api/test/authorization.test.ts`: the deleted model answers `403` at once to the user whose role was kept. It failed before the deletion forgot the kept roles.

## Validation

- `pnpm check` passed: 3223 unit tests, with 1 skipped, and the performance tests; the app-api's 753 among them.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`:
  - `pnpm measure:drag` S1, as above;
  - `pnpm smoke:integration`: 151 of 151 steps passed, the call bounds among them;
  - `pnpm test:gui --trace off access read-only admin-users touch-shell-account`: 14 passed.

## Known limitations

- A grant withdrawn through another instance of the app-api holds for at most 5 s (ADR-0016). One instance runs; before a second does, the kept roles need a forgetting that the instances share.
