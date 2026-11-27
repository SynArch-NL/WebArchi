# Commit summary: the agent's review of the write queue (#234)

## Scope

This commit fixes the findings of the agent's own review of 966e7b1, at high effort, posted on pull request #237.

## The review and its outcome

Eight findings. Each was first refuted where possible, and all eight held.

1. **The queue's wait had no bound.** One slow write held every user and grant write behind it. A queued write whose request the proxy had given up on still ran later, so, for example, a generated password nobody saw could be committed. **Fixed:** a write whose turn has not come within 30 s (`WRITE_QUEUE_MAX_WAIT_MS`) is refused without running. It answers the conflict, "Another change of … came in between; try again". 30 s is well within the 180 s in which the web's proxy waits for an answer (`apps/web/nginx.conf`). A write that has started runs on, as any write did before the queue. The first summary's bound of the wait was wrong, and is corrected.
2. **The other access failures still name IRIs and IDs.** `ValidationFailed` and the failures of HealthyData itself put the internal description in the message that the web shows. **Not fixed here: issue #238.** These are system failures rather than conflicts a user retries, and what they keep for diagnosis is a choice of its own.
3. **The plan's new sentence built on a list that held `deleteModel`.** A model's delete takes neither the registry's lock nor the queue. **Fixed:** the plan lists the writes the code runs under the registry, and says that `deleteModel` is none and leaves an orphan grant, which the next paragraph already tolerates.
4. **That limitation had no issue.** **Fixed** by 3. The first summary says so.
5. **The sharing of the queue was optional, and silent when it was missing.** **Fixed:** `createAccessData` (`apps/app-api/src/access/access-data.ts`) makes the access store and the grant store with one queue. The server makes them only there. A store made on its own, as in the tests of one store, still has a queue of its own.
6. **No test covered the server's wiring.** **Fixed:** the tests of the queue make their stores with `createAccessData`, as the server does.
7. **The queue was not reentrant.** A write that started another inside its turn would have waited for itself, and every later write with it. **Fixed:** such a write is refused at once with an error (an `AsyncLocalStorage` of the queue's own). The writes of another instance in the race tests have a queue of their own, and are not affected.
8. **Both stores spread the optional queue into the registry.** **Fixed:** the option is typed `WriteQueue | undefined`, and both pass it as it is.

## Tests

`apps/app-api/test/access-write-queue.test.ts` gains:
- a write whose turn does not come in time is refused, and never runs;
- a write started inside another's turn is refused at once, and the queue goes on;
- through the access store, a change that waits too long behind a slow write answers the conflict for "the user", while the slow write goes through.

## Validation

- `pnpm check` passed: 3200 unit tests, with 1 skipped, and the performance tests.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`, with the server's stores made by `createAccessData`:
  - `pnpm smoke:integration`: 151 of 151 steps passed;
  - `pnpm test:gui --trace off session admin-users access read-only sso touch-shell-account live-updates`: 20 passed with four workers, and 2 alone.
- The full GUI suite runs in the pull request's CI.
