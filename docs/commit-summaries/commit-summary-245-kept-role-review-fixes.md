# Commit summary: the agent's review of the kept roles (#245)

## Scope

This commit fixes the findings of the agent's own review of 44029ac, at high effort, with the authorization in mind, posted on pull request #250.

## The review and its outcome

Eight candidate findings. Each was first refuted where possible; seven held.

1. **A write with an unknown outcome forgot too early.** A commit that timed out may still be committed by HealthyData later. A lookup in between would read the old role and keep it for 5 s after that commit. **Fixed:** the queue's hook hears whether the write failed. After a failed write the kept roles are held (`RoleCache.hold`): they are forgotten, and no role asked for until the write's time limit to HealthyData has passed is kept. The server gives that limit (`unknownOutcomeHoldMs`, `HEALTHYDATA_WRITE_TIMEOUT_MS`).
2. **A deletion that commits but throws forgot nothing.** A model's or a template's grants go with it outside the queue, and only its announcement forgot. **Fixed:** reading a model's grants for its deletion (`AccessData.relatedTripleIds`, which the editor and the templates use) holds the kept roles from that moment, whatever the deletion's outcome. Its announcement still forgets them.
3. **The kept time started when the answer arrived.** A slow answer could keep a role longer than the 5 s that ADR-0016 states. **Fixed:** the time runs from when the role was asked for. ADR-0016 says so.
4. **The paths most likely to regress were untested.** **Fixed:**
   - the kept time from the asking;
   - the hold, and that it forgets;
   - the queue's hook with the failure, and that a failing hook changes no write's outcome;
   - with the access data as the server makes it: a successful write forgets, a refused one holds, the deletion's read holds and its announcement forgets, and the authorization's answers come from the kept roles.
5. **The adapter for the authorization was copied by hand,** with the uncached `grants.roleOf` beside it. **Fixed:** `AccessData.authority` is what the authorization asks, in the server and in the tests' app alike.
6. **A failing hook could turn a committed write into a reported failure.** **Fixed:** the queue calls the hook after the write, outside its `try`, and a failure of the hook changes nothing of the write's own outcome.
7. **The queue's hook used `roles` before its declaration.** **Fixed:** the roles come first; they ask the grants only at a request.

Not fixed, refuted:

- **Every write of the queue forgets every kept role, also writes that touch no grant.** Forgetting on every write of users and grants is the simple and safe rule. Those writes are rare beside the reads that F1 makes cheaper, and a flag per write would add a path that could miss a grant.

## Validation

- `pnpm check` passed: 3229 unit tests, with 1 skipped, and the performance tests; the app-api's 759 among them.
- The stack runs of the first summary stand: the measurement's read and write did not change, and the holds only keep fewer roles. The full GUI suite runs in the pull request's CI.
