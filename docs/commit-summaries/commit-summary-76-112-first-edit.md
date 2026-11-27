# Commit summary: the first edit after the app-api starts is as fast as the next ones (#76, #112)

## Scope

Issues #76 (workset F10 of the performance plan, the first edit after an import) and #112 (the first edit of a session on the preview). The branch is `perf/76-first-edit` from `main` at `9e5e9fc`. Both issues have one cause, so one pull request closes both.

## The cause

The report is `docs/measurements/performance-first-edit.md`. Only the first edit that the app-api answered since it started was slow: 768 ms, of which 136 ms in HealthyData. An import, a model's first edit, a new session, and the user's cache made no edit slow. The time went into writing the answer.

The answer of an operation carries its inverse, typed as the union of every operation, with compound operations holding a union of their own. The response schema's serializer, fast-json-stringify, picks the branch of a union by validating the value with ajv, which compiles each of those validators at its first use. Outside the stack, the first answer took 613 ms to write, and the next ones 0 ms. A warm-up at start cannot reach the unions inside the branches: after one, a `setBounds` still took 120 ms, and a compound 138 ms.

## Changes

- **`apps/app-api/src/routes/operations.ts`:**
  - the operations route and the import into a model write their `200` answer with `JSON.stringify`, past the schema's serializer (`sendResult`), as `application/json; charset=utf-8`;
  - their refusals keep Fastify's serializer;
  - the schema still describes the answer, for the OpenAPI document and the generated client.
- **Tests:**
  - `apps/app-api/test/operations.test.ts`: a compound's answer, inverse included, passes TypeBox's `Value.Check` of `OperationResult` and is `application/json`. The rename's answer was compared field by field already. (Corrected after the agent's review: this line first said that an answer with a field beyond the contract fails, which held for a rename only; the review fixes hold every answer to it.)
  - `apps/app-api/test/import-into-model.test.ts`: the import's answer is `application/json`.
- **Documents:**
  - `docs/measurements/performance-first-edit.md`, the report;
  - the plan's section 4.7, with F10's outcome.

No Archi source is involved.

## Measurement

On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`, the probe of the report before and after:

| | Before | After |
| --- | --- | --- |
| The first edit after the import | 768 ms (136 ms in HealthyData) | 202 ms (142 ms in HealthyData) |
| The edits after it | 118 to 134 ms | 110 to 121 ms |
| The first edit of a new session | 138 ms | 128 ms |

## Validation

- `pnpm check` passed: 3216 unit tests, with 1 skipped, and the performance tests.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`: the probe as above, and `pnpm smoke:integration`: 151 of 151 steps passed.
- The full GUI suite runs in the pull request's CI.

## Known limitations

- The first edit still costs about 60 ms more in the app-api than the next ones: its first run of the operation's code.
- The other routes keep the schema's serializer. Their first answers in the probe were quick: 80 ms for the view.
