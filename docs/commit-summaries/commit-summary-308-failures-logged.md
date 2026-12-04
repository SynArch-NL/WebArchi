# Commit summary: a failure of storage is logged, and its detail stays out of the answer (#308)

## Scope

Issue #308, a medium finding of the quality review 2026-12 (#333). The app-api answered what HealthyData said to the client and often logged nothing:

- **The answer held the storage's own text.** `StorageUnavailable`, `WritesDisabled`, and `StorageRejected` answered HealthyData's message with the route and the status of the app-api's call, or the network error with its cause: hosts, addresses, scopes. The public health route answered a `detail` with the file of the client certificate or the scope, and a storage failure at the sign-in named the address it could not read.
- **A failure left no line.** The operations route logged none of its 500s and 503s. Reproduced before the change, the same held for more than the issue names: the routes of users, grants, and sessions logged no failure of the storage either, and of the others only a 500 was logged, never a 503.
- **Every route file mapped its errors by hand,** and the refusal of a body that is no file existed three times.

The branch is `fix/308-failures-logged-detail-kept` from `main` at `7ff3b19`.

### What every route file did before

Reproduced with HealthyData in memory failing four ways (a network error with a cause, an answer 500 with a message, a refusal 400, a refusal 403), per route file:

| Route file | Status of an error | Log from 500 up | Message |
| --- | --- | --- | --- |
| `operations.ts` | `OPERATION_ERROR_STATUS` | none | the error's, HealthyData's text for a storage failure |
| `read-models.ts` | `READ_ERROR_STATUS` | 500 only | the same |
| `models.ts` | the catalog's and the import's tables; the list answered 503 for every code | 500 only | the same |
| `templates.ts` | `TEMPLATE_ERROR_STATUS` | 500 only | the same |
| `model-events.ts` | three statuses written out | none | the same |
| `session.ts`, `users.ts`, `access.ts`, `oidc.ts` | `ACCESS_ERROR_STATUS` (`accessFailure`) | none, but for a mail that failed and the provider | the same, with the address or the ID that was read |
| `metamodel.ts` | 503 | none (the load itself is logged) | the message of the failed load, HealthyData's for a load that failed there |
| `health.ts` | 200 | none | `detail` of both dependencies |
| the error handler of `app.ts` | the error's, or 500 | every one | `Internal server error` from 500 up |

## Changes

### One function for an error with a reason code

- **`apps/app-api/src/errors.ts`:** `sendFailure` sends a failure in the error shape and, from 500 up, writes one line `request failed` with the reason code, the status, and the error with its causes and its stack: at `error` for a 500, at `warn` above it. `sendDomainError` sends an error with a reason code: the status from the table of its kind, that line, and the body, with what the refusal names beside it (violations, issues, conflicts). `STORAGE_FAILURE_MESSAGES` holds the fixed message of `StorageUnavailable`, `WritesDisabled`, and `StorageRejected`, which `sendDomainError` answers whatever the error says.
- **`apps/app-api/src/routes/operations.ts`, `read-models.ts`, `models.ts`, `templates.ts`, `model-events.ts`, `apps/app-api/src/access/route-guards.ts`:** every catch of a domain error calls `sendDomainError` with its table. The tables stay where they were, with the statuses they had: the layout's and the view image's refusals of #294 (`LayoutTimeout`, `LayoutBusy`, `LayoutOutOfMemory`, `LayoutTooDeep`, `ViewTooLarge`) answer as before and now leave a line where they are a 503. The event stream uses the reads' table, and the list of the models the catalog's, where each wrote its statuses out.
- **`apps/app-api/src/routes/session.ts`, `users.ts`, `oidc.ts`, `metamodel.ts`:** the 503s that these routes answer without an error (`MailUnavailable`, `NoUsers`, `ProviderUnavailable`, the metamodel that is not loaded) go through `sendFailure`, so they leave the line too.
- **`apps/app-api/src/app.ts`:** the error handler sends through `sendFailure`; what it answers is unchanged.

### What the client reads

- **`apps/app-api/src/models/model-store.ts`:** a refusal of HealthyData that the client can act on has the store's own message (`STORE_REFUSAL_MESSAGES`: `ValidationFailed`, `ConflictingChange`, `RequestTooLarge`, `DatasetFull`, `ValidationTimeout`) and HealthyData's error as its cause, for the log. The violations of a refused validation stay: they are the contract.
- **`apps/app-api/src/models/operations.ts`, `import.ts`, `templates.ts`:** the errors that wrap a store error pass its cause on.
- **`apps/app-api/src/access/store.ts`:** the message of a failed read of a user by the address, and of a user that was not written, names no address. That message now goes to the log, which names a user by the ID.
- **`apps/app-api/src/routes/metamodel.ts`:** a load that failed at HealthyData answers `The metamodel could not be loaded`; the app-api's own reasons (`MetamodelNotInstalled`, `MetamodelMismatch`) keep their message.

### The health route

- **`apps/app-api/src/routes/health.ts`:** the answer has no `detail` any more, for `dependencies.healthyData` and for `dependencies.metamodel`; the status, the time, and the reason code of a failed load stay. An answer that reports HealthyData down or the load failed writes `health: a dependency fails` with the reason at `warn`.
- **`scripts/lib/app-api-readiness.mjs`:** the wait for the metamodel reports the reason code of a failed load where it reported the detail.
- **`packages/app-api-client/openapi/app-api.openapi.json`, `packages/app-api-client/src/generated/types.gen.ts`:** generated; the two `detail` properties are gone.
- `apps/web/src/health.ts` is unchanged: its `detail` is optional, so the status panel shows the state without a second line.

### The refusal of a body that is no file

- **`apps/app-api/src/routes/file-body.ts` (new):** `fileBody` answers 415 `UnsupportedMediaType` or 400 `InvalidFile`, for the import of a model, the import into a model, and the template to add.

### Documents

- **`docs/adr/0015-access-to-healthydata.md`:** amended with "What a client reads of a failure of the storage": the decisions below and what was not chosen. `docs/adr/README.md` (the row of ADR-0015) and `docs/adr/0014-operations-api.md` (its error table) point at it.
- **`docs/development-agreements.md` §7:** the one function, and that no answer holds what HealthyData said.
- **`docs/testing.md`:** "A running stack's log" names the line of a failure and the line of the health route.

### Decisions

- **No client reads HealthyData's text, signed in or not** (the issue's open question). A fixed message and the reason code; the detail is in the log.
- **The violations of `ValidationFailed` are the contract; HealthyData's sentence is not.** The store writes the message of the refusals that a user can act on.
- **The health route answers everyone alike, without a reason.** Decision 5.9 of the end-user authentication plan keeps it public and set details for admins aside.
- **The log holds the detail:** HealthyData's message with the route of the app-api's call, which has no query, or the network error. That follows the row "What the request logs of a stack hold" of the decisions index. An e-mail address that a sign-in sent is not logged.

## Validation

- `apps/app-api/test/failure-answers.test.ts` (new, 67 tests): the real app over HealthyData in memory that fails four ways, with the real logger read line by line. For a read of every route file, an edit (its read and its write), an import, a new model, and the sign-in by password and by code: the status, the code, the fixed message, nothing of what the storage said in the answer, and one line with the code, the status, and that detail. Also the store's own messages with the violations, a 500 `StoredModelInvalid` of the operations route with its line, no line below 500, the health answer and its line, the metamodel route, the error handler, and two checks of the sources: no route file answers from 500 up by hand, and the refusal of a body that is no file exists once.
- Mutations that make it fail: `sendDomainError` answering the error's message (the storage tests fail); `sendFailure` without its log line (the same); the health answer with `detail`; the store keeping HealthyData's message; a route sending its 503 by hand; the address back in the store's message.
- `apps/app-api/test/operations.test.ts` and `health.test.ts`: three tests expected the scope, `HTTP 401`, and the `detail` in an answer; they now expect them absent.
- `apps/app-api/test/memory-healthydata.ts`: the option `instead`, an answer or a network error in place of the memory's.
- `pnpm check`: green on the final tree (generated files current, type check, lint, format, documents, dependency rules, 3,787 unit tests with 2 skipped, the 20 performance tests).
- Smoke: on a new smoke stack with HealthyData at `f6071c6`, its `origin/main` (`pnpm healthydata:check`): `pnpm smoke:integration` 161 of 161 steps, and the GUI flows `session.spec.ts` (3 tests) and `quick-edits.spec.ts` (9 tests), which meets the refusals of an edit.
- Not run: the full GUI suite (the two flows above only), `pnpm compare:archi`, and the preview rollout, which follows the merge.

## Known limitations and follow-up

- **A failure of the storage while a request is authenticated answers `500 InternalError`,** not `503 StorageUnavailable`: the authentication reads the user in a hook, and its `AccessError` reaches the error handler, which logs it and hides it. Every request of a signed-in user answers so while HealthyData is down. Not changed here: the issue is about the route files; reported for an issue of its own.
- **The messages of access failures below 500 still name IRIs and IDs,** which is issue #238.
- **The web's status panel** shows `Unreachable from the App API` without a second line; issue #328 replaces its own `fetch` by the generated client, whose types no longer have `detail`.
- The preview needs a rollout after the merge (the app-api changed).
