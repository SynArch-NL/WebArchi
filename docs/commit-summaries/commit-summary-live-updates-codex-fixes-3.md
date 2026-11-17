# Commit summary: the third external review of the event streams

Refs #145. The external review of pull request #146 at `96965d6` had one P2 finding, fixed here.

## Fixed

- **"Recheck access before sending the initial hello"** (`apps/app-api/src/routes/model-events.ts`).
  - The route's authorization reads the caller's grant before the stream listens to the changes. A grant taken away between that read and the listening was in neither: the stream sent `hello` and told the following changes until its next recheck, up to 60 s later.
  - The stream now checks the caller's access once more after it listens, together with its read of the last change. When the caller may no longer read the model, the stream stops listening, gives back its place in the limit, and answers `403 Forbidden` before anything is streamed. A failed check refuses too (fail closed).
  - The contract adds the `403` answer, which the authorization already gave.
  - ADR-0019 says what opening the stream does.
  - Tests (`apps/app-api/test/model-events.test.ts`):
    - a check at the opening that fails answers `403`, and the stream no longer listens;
    - the two tests of the hold during a check let the opening's check pass first.

## Archi

Nothing ported.

## Validation

- `pnpm check`: generation, types, lint, format, dependency rules, unit and performance tests.
- Not run again: the smoke suite and the GUI tests on the smoke stack.
  - A stream that may open does as before. The only new answer is `403`, for a caller who has just lost the model.
  - The run of the first commit used HealthyData `main` at `6435479`: 151 of 151 steps, 126 of 126 flows.
