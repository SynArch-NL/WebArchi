# Commit summary: the external review of the event streams

Refs #145. The external review of pull request #146 at `5cf025b` had two P2 findings. One is fixed here. The other stays, with the reason below.

## Fixed

- **"Subscribe before reading the opening snapshot"** (`apps/app-api/src/routes/model-events.ts`).
  - The stream read the model's last change and only then listened to the changes. A change or a grant taken away that was published during that read was in neither: the client stayed stale until the next change, and a revoked user kept the stream until the next recheck.
  - The stream now listens first and keeps what comes during the read. It tells those changes after `hello`, in their order: a grant change checks the stream again, and a deletion ends it.
  - A change that the read already saw is told once more, which costs the client one read.
  - When the read fails, the stream stops listening and gives back its place in the limit.
  - Test (`apps/app-api/test/model-events.test.ts`): a change published while the stream reads the last change arrives after `hello`. The stand-alone app of the CORS test is now a helper that both tests use.

## Stays

- **"Compare a unique change revision"** (`apps/web/src/api/modelEvents.ts`).
  - The last change (who, when to the millisecond, which operation) is what the model stores and what its read answers. The comparison takes it as it is.
  - For two changes to look the same, one user must start two operations of the same type in the same millisecond, from two tabs, and the reading tab's stream must drop exactly between their two commits. Even then, the next change, a return to the window, or a reload shows the model.
  - A unique revision would need a new stored value on the model and a change of the contract of every read that carries it. That is out of proportion to such a case.
  - It is listed as a known limitation in `commit-summary-live-updates.md`.

## Archi

Nothing ported.

## Validation

- `pnpm check`: generation, types, lint, format, dependency rules, unit and performance tests.
- Not run again: the smoke suite and the GUI tests on the smoke stack.
  - The fix moves the subscription of a stream before its read, and the stream's messages and their order after `hello` are as before.
  - The run of the first commit used HealthyData `main` at `6435479`: 151 of 151 steps, 126 of 126 flows.
