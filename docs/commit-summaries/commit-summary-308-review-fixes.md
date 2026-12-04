# Commit summary: the review fixes of the failures that are logged (#308)

## Scope

The fixes of the first review of pull request #366 (issue #308), the agent's own review ("Claude review"): reviewers for correctness, for security and tests, and for the documents and the rules, and after them a refutation of every candidate. Twelve candidates; two were refuted (the web's status panel, which issue #328 covers, and the `warn` line of a 503 that says the metamodel still loads, which is the decision of the first workset), and ten hold: three P2 and seven P3. Eight are fixed here and two stay, with their reason below.

The first commit summary (`commit-summary-308-failures-logged.md`) is not changed. Its known limitation "a failure of the storage while a request is authenticated answers `500 InternalError`" no longer holds: this workset ends it (finding 2).

## Findings and changes

### 1. `MetamodelUnavailable` answered the failed load's own text (P2, fixed)

The 503 of the validation and of an edit that needs the relationship rules or the viewpoints answered `The relationship rules are not loaded: …` with HealthyData's message or the network error, because only `GET /api/metamodel` had a fixed message for this load.

- **`apps/app-api/src/errors.ts`:** `MetamodelUnavailable` is in `STORAGE_FAILURE_MESSAGES` with `METAMODEL_UNAVAILABLE_MESSAGE` (`The metamodel could not be loaded`), so `sendDomainError` answers it whatever the error says.
- **`apps/app-api/src/models/catalog.ts`, `operations.ts`:** the four places that make this error (the rules of the validation, the rules and the viewpoints of an edit, the rules of the CSV import) give it that message and the failed load as its `cause`, for the log. `ModelCatalogError` takes the options of an error for that.
- **`apps/app-api/src/models/templates.ts`:** the template's error for a catalog error of the storage or the metamodel has the catalog's error as its cause.
- **`apps/app-api/src/routes/metamodel.ts`:** uses the same constant.
- **Checked beside it,** every error with a reason code whose message is built from a caught error (`error.message`, `String(error)`, and `cause` in `apps/app-api/src`): the storage codes answer the fixed message already; `StoredModelInvalid` (500) and `StoredUserInvalid` (500) say in the app-api's own words (the RDF mapping's, the access store's) what of the stored model or user does not fit, with IRIs of that model or user and nothing of HealthyData, the network, or a file, and stay; `MetamodelMismatch` and `MetamodelNotInstalled` are the app-api's own reasons; the refusals below 500 that quote a parser (`InvalidFile`, `InvalidValue`, `ImportConflict`, a search's regular expression) are about the client's own input; the provider's failures answer fixed messages; the layout worker's error reaches the error handler, which hides it.

### 2. A storage failure while the request's user or role is read answered `500 InternalError` (P2, fixed)

- **`apps/app-api/src/app.ts`:** the error handler sends an `AccessError` with the code `StorageUnavailable` or `WritesDisabled` through `sendDomainError` with the access table. Such an error comes from the hooks that authenticate and authorise a request, where no route catches it. The answer is `503` with the fixed message and one `request failed` line at `warn`, as for the same failure in a route.
- This holds for every route with a session, a public route called with a session token included: `GET /api/health` with a session answers `503 StorageUnavailable` while the user cannot be read, where it answered `500 InternalError` (see "Known limitations").

### 3. A mail that the SMTP server refuses was logged with the recipient's address (P2, fixed)

- **`apps/app-api/src/mail/mailer.ts`:** `withoutRecipient` reduces a transport's error to a `MailTransportError`: its name and message with the recipient's address taken out (whatever its case), its code, the SMTP command and status, and its causes reduced the same way to a depth of three. The list of rejected recipients, the per-recipient errors, and the raw response are not kept. The SMTP mailer throws only that.
- **`apps/app-api/src/mail/graph.ts`:** a refusal of Graph or Entra (`GraphMailError`) names its status and code alone and passes as it is; any other failure of a send is reduced the same way.
- The routes are unchanged: `sendCode` in `routes/session.ts` is the only place that mails (the sign-in with an unverified address and the code request), and both log what the mailer throws.

### 4. The refusal test had no row for 409 (P3, fixed)

`ConflictingChange` is a row of the refusals in `failure-answers.test.ts`.

### 5. The cause of an import's and a template's refusal was untested (P3, fixed)

A new test sends an import, a new model, and a template through a 409, a `ValidationTimeout`, and a `DatasetFull` of HealthyData, and expects the store's message in the answer and HealthyData's words in the line from 500 up.

### 6. No test drove a storage failure through the routes of users and grants, or a signed-in session (P3, fixed)

Tests with a signed-in admin, per way of failing: a read, the list of the models, the session, and an edit while the user must be read; a read while the role must be read; and the write of a user and of a grant.

### 7. The source guard and `UndeclaredRoute` (P3, fixed)

- **`apps/app-api/src/access/authorization.ts`:** the 500 of a route without an access declaration goes through `sendFailure`. Its line is `request failed` with the code `UndeclaredRoute`, the status, and an error that names the method and the route, where it was a line of its own (`the route declares no access requirement`, with `route` and `method`).
- **`apps/app-api/test/failure-answers.test.ts`:** the guard reads every file under `apps/app-api/src` but `errors.ts`, and refuses an error body with a status that is not written out below 500, a `.code(…)` that is not a written-out status below 500, a `.status(…)`, and an assigned `statusCode`.

### 8. The plan's sentence on the health answer (P3, fixed)

**`docs/end-user-authentication-plan.md` §2.5:** the health answer stayed as it was in iteration 20, and since #308 holds no `detail`, with a pointer to ADR-0015.

### Not fixed

- **The violations of `ValidationFailed` are HealthyData's own and answered as given (P3).** No code changes: keeping them is the contract of ADR-0014. ADR-0015's sentence now says what they are (the nodes that the change made invalid, the user's own model as long as the rest of the dataset is valid) and that the other case is not decided here. Whether a violation is filtered to the caller's model is noted on issue #238.
- **A write of users or grants that HealthyData refused for good reads "the storage did not answer … try again later" (P3).** The mapping of every other store code onto `StorageUnavailable` in the access data is older than #308, and a code of its own would change the contract of the access routes. It is noted on issue #238, which is about the access failures in the user's terms.

### Documents

- **`docs/adr/0015-access-to-healthydata.md`:** `MetamodelUnavailable` and the failure while the user or the role is read among the answers with a fixed message; what the violations are; that the one line holds for the error handler and the authorization hook, and what the guard checks; that no line holds an address a sign-in sent, with the mail transport's reduced error.
- **`docs/development-agreements.md` §7, `docs/testing.md` ("A running stack's log"):** the same, in their words.

## What a client receives and what is logged, changed in this workset

| Where | Before | Now |
| --- | --- | --- |
| `GET /api/models/:id/validation`, an edit that needs the rules or the viewpoints, a CSV import, while the metamodel cannot be loaded | 503 `MetamodelUnavailable`, message with the failed load's text | 503 `MetamodelUnavailable`, `The metamodel could not be loaded`; the log line's error has the failed load as its cause |
| Any route with a session, while the user or the role cannot be read | 500 `InternalError`, `Internal server error`, line at `error` | 503 `StorageUnavailable` (or `WritesDisabled`), the fixed message, line `request failed` at `warn` |
| A route without an access declaration | 500 `UndeclaredRoute`, line `the route declares no access requirement` | the same answer; line `request failed` with `code`, `statusCode`, and the route in `err` |
| A mail that fails (`the code could not be mailed`, `a sign-in code could not be mailed`) | the answer unchanged; `err` was the transport's error with the recipients | the answer unchanged; `err` is a `MailTransportError` without the address |

## Validation

- `apps/app-api/test/failure-answers.test.ts` (110 tests, 67 before) and `graph-mailer.test.ts` (one more). Mutations that make them fail:
  - `MetamodelUnavailable` taken out of the table of fixed messages (16 tests), and the cause dropped from the edit's error (12);
  - the error handler without the access codes (20);
  - the SMTP mailer throwing the transport's error (2), and the Graph mailer likewise (1);
  - the store answering HealthyData's message for a 409 (2);
  - `cause` dropped from the import's error (1) and from the template's (1);
  - `sendDomainError` answering an `AccessError`'s own message for `WritesDisabled` (1);
  - a route answering with `reply.status(TABLE[code])`, a hook answering with `.code(status)`, and the authorization hook answering its 500 by hand (the guard, each).
  - One mutation passes, as intended: the old message back at the catalog alone, because the table answers the fixed message whatever the error says.
- `apps/app-api/test/unknown-route.test.ts`: expects the new line of `UndeclaredRoute`.
- `apps/app-api/test/operations-app.ts`: the options `viewpoints` and `access.mailer`.
- `pnpm check`: green on the final tree of the code (generated files current, type check, lint, format, documents, dependency rules, 3,831 unit tests with 2 skipped, the 20 performance tests); the app-api's own 1,022 unit tests pass.
- Smoke: on a new smoke stack with HealthyData at `f6071c6`, its `origin/main` (`pnpm healthydata:check`): `pnpm smoke:integration` 161 of 161 steps, and the GUI flows `session.spec.ts` (3 tests) and `quick-edits.spec.ts` (9 tests).
- Not run: the full GUI suite (the two flows above only), `pnpm compare:archi`, and the preview rollout, which follows the merge.

## Known limitations and follow-up

- **A public route called with a session token answers `503 StorageUnavailable` while the user cannot be read,** `GET /api/health` included, which then does not report how the dependencies stand. Before it answered `500 InternalError` there, so this is no regression; whether a public route should go on without the session in that case is reported for a decision and is not changed here.
- The two findings that stay are noted on issue #238.
- The limitations of the first workset that still hold: issue #238 (IRIs and IDs in access failures below 500), issue #328 (the web's status panel), and the preview rollout after the merge.
