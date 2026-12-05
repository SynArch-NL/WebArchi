# Commit summary: the second external review of the event streams

Refs #145. The external review of pull request #146 at `5962c6d` had two P2 findings. Both are fixed here.

## Fixed

- **"Retain the hello until the initial model read settles"** (`apps/web/src/editing/EditingContext.tsx`).
  - A workbench that opens reads the model and opens its stream at the same time. When `hello` came before the model's first read answered, the comparison of their last changes was skipped.
  - That read could have begun before a change, B, that came before the stream listened. The workbench then showed the state before B, and no `change` would tell it.
  - Without a read yet, `hello` now waits for the read under way, or for its restart, and compares when it answers.
  - Test (`apps/web/test/liveUpdates.test.tsx`): with the model's read held back, a `hello` with another last change reads the model again once the first read has answered.
- **"Pause change delivery while rechecking revoked access"** (`apps/app-api/src/routes/model-events.ts`).
  - While a check of the stream ran, as after `access` for the caller's grant, `change` went on being told. A caller whose grant was just taken away could still hear another change, with its actor, time, and operation types, before the check ended the stream.
  - Changes heard during a check are now held. They are told once the check finds that the caller may still read the model, and dropped when it does not; the stream then ends (fail closed).
  - Tests (`apps/app-api/test/model-events.test.ts`, on the route alone with a check that the test releases): a revoked check tells `access` and ends without the change; an allowed check tells the change after `access`.

## Archi

Nothing ported.

## Validation

- `pnpm check`: generation, types, lint, format, and dependency rules pass, and 2,917 of 2,918 unit tests. The one that failed, `scripts/lib/acme-sidecar.test.mjs` ("hands the propagation wait to lego"), reached its 5 s timeout under the load of the full run (#95). It passed when run again on its own, as did `pnpm test:performance`.
- Not run again: the smoke suite and the GUI tests on the smoke stack.
  - The fixes change the order of what a stream and a workbench do around a check and around the first read; the messages and the reads are the same.
  - The run of the first commit used HealthyData `main` at `6435479`: 151 of 151 steps, 126 of 126 flows.
