# Commit summary: the review fixes of the @hey-api clients

Refs #157. The own review of pull request #162 at its first commit was the full form (correctness, regressions and edge cases, security, tests, documentation and the agreements), with the generated folders left to `pnpm generate:check`. Each finding was then checked by an attempt to refute it. Eight findings survived; seven are fixed here, and one is fixed in part.

## Fixed

- **A failure without an answer is now rejected once, in the client.** This fixes three findings, all of which had the same root: the first commit rebuilt openapi-fetch's rejection call by call.
  - The gaps: a failure while the body of a 2xx response is read (a timeout, an abort, a reset) passed through `send` and `answered` as data `undefined`. That gave a TypeError in the app-api, or an edit reported refused that the server had stored. And an empty 2xx body without `Content-Length` parsed as `{}`, where openapi-fetch's `response.json()` failed.
  - `packages/healthydata-client/src/reject-without-answer.ts` and its copy in `packages/app-api-client` add two interceptors to the generated client:
    - a response interceptor that makes an empty successful body without a length a `SyntaxError`;
    - an error interceptor that rethrows every error without a response or beside a successful one.
  - The generated call now rejects exactly where openapi-fetch did: a network failure, a timeout or abort, a failed read of the body, and a successful answer that is not JSON. An error status still comes back as `{ error, response }`.
  - `send` is back to its old logic, `answered` only tells the type that the response is there, and the health probe's branch for a missing response only serves the type.
- **No tests of the paths without an answer.** `packages/app-api-client/test/client.test.ts` now tests:
  - a network failure;
  - an abort, as React Query aborts a read;
  - a non-JSON 2xx;
  - an empty 2xx without a length;
  - a body whose read fails after a 2xx status;
  - `expectOk` for a success and for a refusal.

  The HealthyData test of an actor beyond its limits again expects the call itself to reject.
- **The fixture recorder.** `scripts/record-web-fixtures.mjs` writes `MetamodelResponse` into the metamodel fixture, as the committed fixture has it.
- **The delete of a model.** `useDeleteModel` builds no `AppApiError` of its own: it calls `expectOk`. Its fallback message for a refusal without the app-api's reason is now the status with its text, as every other call of the client has it.

## Fixed in part

- **The generated code is checked by neither tsc nor ESLint.** The fetch client stays under `@ts-nocheck`, and ESLint keeps skipping the generated folders: their code is third-party, regenerated, and compared by `pnpm generate:check`. The risk named, syntax that Node cannot strip, now has a test. `scripts/lib/openapi-client.test.mjs` loads both clients in a plain Node process, as the app-api and the scripts load them, and it also tests `staleFiles` and the headers.

## Archi

Nothing ported.

## Validation

- `pnpm check`: 2935 unit tests, the same 1 skipped as before.
- In one session on a fresh smoke stack with HealthyData `main` at `b9b68fa`, with the code of this commit: `pnpm healthydata:contract` (the contract equals the snapshot), `pnpm smoke:integration`, 151 of 151 steps, and `pnpm test:gui`, 126 of 126.

## The external review

The external review of `06ad205` found one point (P2), fixed in the commit after it. The interceptor rejected an empty successful body only without a `Content-Length`. A `200` with `Content-Length: 0` still became `{}`, a success without its data, where openapi-fetch gave no data and `expectData` refused it. Every empty successful body other than a 204 now rejects as a `SyntaxError`. Every bodyless success of the app-api's contract is a 204, and so is every one of HealthyData's. Two tests cover a 200 of length 0 and a 204.

Validation of that commit: `pnpm check` (2937 unit tests, the same 1 skipped), and on a fresh smoke stack with HealthyData `main` at `b9b68fa` `pnpm smoke:integration`, 151 of 151, and `pnpm test:gui`, 126 of 126.
