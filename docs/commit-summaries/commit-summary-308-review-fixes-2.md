# Commit summary: the second review's fixes of the failures that are logged (#308)

## Scope

The fixes of the second review of pull request #366 (issue #308), the agent's own review ("Claude review") of the commit with the first review's fixes (`53c1190`). Seven candidates; five were refuted (a public route called with a session, which the description puts forward as a choice; the untested cause of a template's catalog failure, which nothing can observe; the messages of `StoredModelInvalid` and `StoredUserInvalid`, unchanged by the pull request; the mutations of the first fixes, which all fail as claimed; the documents against the code), and two hold: one P2 and one P3. Both are fixed here.

The earlier commit summaries are not changed. What `commit-summary-308-review-fixes.md` says of the mail transport's error (finding 3 there: the message with the recipient's address taken out) is how that commit worked; this workset replaces it.

## Findings and changes

### 1. The reduced error of a mail transport still held the address in another form than the stored one (P2, fixed)

The first fix took the literal text of the recipient's address out of the transport's message. The SMTP transport sends a domain outside ASCII in its ASCII form and a quoted local part without its quotes, and the server quotes what it received, or the mailbox alone, so the logged message still named the user.

No form of the address is chased. The error that the mailers throw is now built from fields that cannot hold an address, and the transport's and the server's text is not kept at all.

- **`apps/app-api/src/mail/mailer.ts`:** `reducedMailError` (it replaces `withoutRecipient`, and no longer takes the recipient) builds a `MailTransportError` from
  - the name of the error's class, when it has the form of one (`TypeError`, `TimeoutError`), else `Error`;
  - the code of the transport (`code`, such as `EENVELOPE`) and the system's code that the transport replaced by its own (`systemCode`, such as `ECONNREFUSED`), when they have the form of a code;
  - the SMTP command (`command`), when it is one of the steps the transport names (`CONN`, `EHLO`, `STARTTLS`, `AUTH …`, `MAIL FROM`, `RCPT TO`, `DATA`, `RSET`, `API`);
  - the status of the server's response (`responseCode`, a whole number from 100 to 599) and its enhanced status (`enhancedStatus`, the digits `5.1.1` at the start of the response, RFC 3463);
  - one fixed sentence per kind of failure, chosen by the code or the name: the server refused the sender or the recipient, refused the message, the sign-in to the server failed, TLS could not be started, the connection failed, the server did not answer in time, its name could not be resolved, it answered out of turn, or the mail could not be sent;
  - its causes, built the same way, to a depth of three.

  A field in any other form is dropped. The message reads, for instance, `The mail server refused the sender or the recipient (Error EENVELOPE, at RCPT TO, answer 550 5.1.1)`.
- **`apps/app-api/src/mail/graph.ts`:** the code of Graph's or Entra's error body is kept only when it has the form of a code (letters, digits, `_`, `.`, at most 64 characters); the body's message was never read and still is not. A refusal is logged as before with its HTTP status and that code. Any other failure of a send is built by `reducedMailError`.
- The routes are unchanged: they log what the mailer throws.

What an operator loses is the server's own sentence (such as the relay's name or its reason in words) and, for a network failure, the address and port in the system's message; the step, the status, the enhanced status, and the system's code stay, and the server is the configured one.

### 2. A defect in the read of the user or the role answered `503 StorageUnavailable` (P3, fixed)

`accessFailureOf` (`apps/app-api/src/access/access-error.ts`) mapped every error that was no error of the model store, of the HealthyData client, or of the access stores onto `StorageUnavailable`. The reads wrap the mapping of the stored triples too, so a `RangeError` or `TypeError` of the app-api's own code was answered as an outage; the first review's fix carried that from the routes of users and grants to every signed-in request.

- **`apps/app-api/src/access/access-error.ts`:** the mapping is narrowed instead of the error handler, because every caller wants the same. Only a storage failure is mapped (`ModelStoreError`, and `HealthyDataError`, which is also what the client throws for a network failure, a timeout, and an answer that is no JSON); an `AccessError` passes; any other error is thrown on as it is. The error handler and `accessFailure` of the routes already answer such an error as `500 InternalError` with a line at `error`.
- **Checked beside it:** the 23 places that call `accessFailureOf` (corrected by the third review: this said 47) (`access/store.ts`, `access/grants.ts`) all throw its result, in a `catch` of a read or a write of the access data, so throwing inside it reaches the same callers. `StoredUserInvalid`, which the mapping of a user throws itself for triples that form no user, is an `AccessError` and stays `500 StoredUserInvalid` in a route and `500 InternalError` in a hook, as before. The model routes do not use this mapping.

### Documents

- **`docs/adr/0015-access-to-healthydata.md`:** how the mail transport's error is built and why no text is kept; that only a storage failure in the read of the user or the role answers 503, and a defect stays a 500.
- **`docs/testing.md` ("A running stack's log"):** what the line of a mail that could not be sent holds, with an example; the same sentence on the defect.

## What a client receives and what is logged, changed in this workset

| Where | Before (`53c1190`) | Now |
| --- | --- | --- |
| A mail that fails through SMTP (`the code could not be mailed`, `a sign-in code could not be mailed`) | `err.message` was the transport's message with the server's response, the stored form of the address replaced by `<recipient>`; `err` had `code`, `command`, `responseCode` | `err.message` is a fixed sentence with the class, the codes, the command, and the status; `err` has `code`, `systemCode`, `command`, `responseCode`, `enhancedStatus`, each only in its form; nothing of the server's response or the transport's message |
| A mail that fails through Microsoft Graph otherwise than by a refusal (the network, a timeout) | `err.message` was the platform's message with the stored form of the address replaced | the same fixed sentence with the class and the code, and the causes built the same way |
| A refusal of Microsoft Graph or Entra | `Microsoft Graph refused the mail: HTTP <status> <code>` with any string that the body gave as its code | the same, with the code only when it has the form of a code |
| A request of a signed-in user, or a route of users, grants, or sessions, while a read of the access data throws an error that is no storage failure | 503 `StorageUnavailable`, the fixed message, line `request failed` at `warn` with an `AccessError` | 500 `InternalError`, `Internal server error`, line `request failed` at `error` with the error itself |

The answers of a mail that fails are unchanged (503 `MailUnavailable` for the code that verifies an address, 202 for a code request).

## Validation

- `apps/app-api/test/failure-answers.test.ts` (114 tests, 110 before):
  - the code to verify an address, through the app with the real SMTP mailer against a server that refuses the recipient and quotes the address as it received it and the mailbox alone, for an address as it is stored, one with a domain outside ASCII, and one with a quoted local part: the line holds the fixed sentence and the fields, and no line of the request holds a part of the address, the address as the server received it, or a word of the server's response;
  - a stored `createdAt` of a user that is no date, written past the app-api: 500 `InternalError` at `error` with the `RangeError`, in the hook that authenticates and in the route that reads a user, and 200 again once the value is restored.
- `apps/app-api/test/mailer.test.ts` (19 tests, 5 before): the real SMTP mailer against a server that refuses at `MAIL FROM`, `RCPT TO`, `DATA`, and after the message, and says the address, the mailbox, and the message's text with its code in its refusal, for the three forms of the address; the error is written by the real logger, and the line holds the step and the status and none of those. A server that cannot be reached (`ESOCKET` with `ECONNREFUSED`, at `CONN`). An error whose every field holds an address, a code, or a token: no field is kept. The depth of the causes.
- `apps/app-api/test/graph-mailer.test.ts` (9 tests, 7 before): a refusal whose body names the address, the token, and the mail's code, also as its code; a network failure whose message names them; a timeout. The real logger's line holds the status or the system's code and none of them.
- Mutations that make them fail:
  - the transport's message appended to the built one (the 14 new tests of the SMTP mailer, 2 of the Graph mailer, and the 4 of the app);
  - Graph's code kept in any form (1);
  - `accessFailureOf` mapping every other error onto `StorageUnavailable` again (2).
- `pnpm check`: green on the final tree of the code (generated files current, type check, lint, format, documents, dependency rules, 3,851 unit tests with 2 skipped, the 20 performance tests).
- Smoke: on a new smoke stack with HealthyData at `f6071c6`, its `origin/main` (`pnpm healthydata:check`): `pnpm smoke:integration` 161 of 161 steps, and the GUI flow `session.spec.ts` (3 tests).
- Not run: the full GUI suite (the flow above only), `pnpm compare:archi`, and the preview rollout, which follows the merge.

## Known limitations and follow-up

- The log no longer holds the mail server's own sentence of a refusal. An administrator who needs it reads the mail server's log with the time of the line; the step and the status say which refusal it was.
- The limitations of the earlier worksets that still hold: issue #238 (IRIs and IDs in access failures below 500, and the two findings of the first review noted there), issue #328 (the web's status panel), the public route called with a session (put forward as a choice in the pull request), and the preview rollout after the merge.
