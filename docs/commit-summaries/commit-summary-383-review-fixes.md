# Commit summary: the review fixes of the event stream after a revocation (#383)

## Scope

The fixes of the agent's own review of the pull request for issue #383 (an event stream tells nothing after the caller's grant was taken away during a check). The review had seven candidate findings; after the refutation, five held (one P2, four P3) and two were refuted. All five are handled here; four change the code, a test, or a document, and one (the unbounded run) is changed in part and accepted for the rest, with the reason below.

## Changes

1. **No test pinned how a passing check hands its `access` on to the check queued behind it** (P2, `apps/app-api/src/routes/model-events.ts`). Either half of "the queued check announces when either of them did" could be dropped with all tests green. Two tests in `apps/app-api/test/model-events-held.test.ts` now run a check of a changed grant and a periodic check, both passing, in each order, and expect `access`, then the held change:
   - "tells `access` for a change of the grant during a periodic check once the check of the grant passes, then what it held";
   - "tells `access` for a change of the grant once a periodic check that came during its check passes, then what it held".
2. **A run of chained checks grew without bound** (P3, `checkAgain`). Each check queued behind another was a recursive `await checkAgain(next)`, pending until the last check of the run settled. `checkAgain` now runs the checks of a run in one loop: a check queued while one runs is taken up by the same call, and its `announce` is folded into the run's. No call waits on another, and what is told is unchanged. What is held still grows with the run; that stays, as accepted (below).
3. **ADR-0019's closing sentence of "What a stream tells during a check"** promised that a caller hears nothing of the model that came after its grant was taken away (P3). The stream can only act from when the app-api announces the removal, which follows its commit. The sentence now says "from when the app-api announces that its grant was taken away", and that a change committed just after the removal can be told before that announcement.
4. **The test "holds a periodic check that came during a check of a changed grant the same way" ran the reverse order** (P3): the grant changes during a periodic check. It is renamed "holds what came after a change of the grant during a periodic check the same way"; the order its old title named is now tested by the second test of item 1.
5. **The comment on the `deleted` change** in `apps/app-api/src/models/changes.ts` still said that every stream of a deleted model hears so (P3). It now says that a stream whose check of access was under way and answers no ends with `access` alone, with a reference to ADR-0019.

The first commit summary of this pull request is unchanged: its statements stay true. Its "Known limitations and follow-up" names the growth of what is held without a conclusion; the conclusion is here.

### Mutations

| The mutation, as applied | Killed by |
| --- | --- |
| The run's `announce` becomes the queued check's alone (`announcing = next`) | "tells `access` for a change of the grant once a periodic check that came during its check passes, then what it held" |
| The queued check's `announce` is not folded in (the line removed) | "tells `access` for a change of the grant during a periodic check once the check of the grant passes, then what it held" |

Both mutations were applied alone to the loop, and the file restored after. Before the loop, both survived the 36 tests of the two files.

## Archi source files

None: nothing is ported.

## Validation

- Targeted: `model-events-held.test.ts` and `model-events.test.ts`, 38 of 38 tests (16 and 22).
- `pnpm check` passed: the generator check, typecheck, lint, formatting, the documents, the architecture rules, 5118 unit tests with 2 skipped, and the 20 performance tests.
- Smoke: `pnpm smoke:integration` on a fresh smoke stack with HealthyData at `main` `f6071c6`, 163 of 163 steps passed (the model-events smoke among them). No GUI spec was run: the web is unchanged.

## Known limitations and follow-up

- **What is held during a run of checks is not bounded** (accepted). A run lasts while each of its checks hears another change of the caller's grant, or a periodic check, before it answers. The periodic check alone cannot keep a run going while a check lasts less than the 60 s period (corrected by the second round of review fixes: this sentence first said so for every timeout). A check makes its reads of the storage in turn (the session's user, then the caller's grant, where not cached), each bounded by `HEALTHYDATA_TIMEOUT_MS`: at its default of 5 s a check stays far below the period, but the variable may be set up to 120 s, and from 30 s a storage that answers slowly within it can make a check outlast the period. The periodic check alone then keeps the run going, and what is held waits until one check answers within the period; it is never told to a caller that a check found without the grant. Apart from that, only a change of the grant can keep a run going, and the app-api announces one only for a write of the grant (`setGrant`, `removeGrant`), which needs the `manage` role on the model: an owner or an administrator, who can also take the grant away. The run breaks as soon as one check answers before the next write of that grant is announced, and what is held is what the stream would have told meanwhile. A bound would have to tell held changes before the run's last check passes, which is what issue #383 removed, or end the stream, which a reconnection would follow; neither is worth it for a case that only the model's managers, or a storage slower than the period behind a timeout raised far above its default, can make.
