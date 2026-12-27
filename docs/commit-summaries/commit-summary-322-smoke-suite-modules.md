# Commit summary: the smoke suite's steps of the users and the sessions are modules with a client per caller (#322)

Refs #322: the second of its pull requests, and the first of the split of `tests/integration/smoke-suite.mjs`. The issue holds the plan of the rest.

## Scope

- The suite was one script of 4,723 lines whose steps shared variables of the module and a patched global `fetch` that carries the token of whoever the suite is at that moment. Who makes a call could not be read at the call.
- This change makes the parts that a module needs, and moves 21 of the 97 steps that the script itself holds: the role users, the ways to sign in, single sign-on, the sessions, the users with their codes, an admin's own account, and the limits on signing in.
- No step of the app-api or the web changes, and no step of the suite is added, removed, or renamed.

## Changes

- **The context,** `tests/integration/smoke/context.mjs`: the addresses, the time limits, a client per caller, the sign-in with a mailed code, the mails, and `shared`. `smoke-suite.mjs` makes one and hands it to each module.
- **A client per caller,** `tests/integration/smoke/clients.mjs` and `tests/integration/smoke/roles.mjs`: `anonymous`, the five role users, and the admin, and `withToken` and `withCookie` for any other caller. A step calls `reader.fetch(…)`. A client adds the credential of its caller, refuses a call that brings its own, and sends through the `fetch` of the process as it was before the suite patched it.
- **What a step gives to a later one** goes through `shared` by name (`createShared` of `scripts/lib/smoke-runner.mjs`). A step that needs a value or a role that is not there throws `NotGiven`, which says what is missing. The runner skips that step when a step before it failed, and fails it when none did. Eight checks at the head of steps (`skip('no reader')` and the like) are gone for it.
- **The steps,** `tests/integration/smoke/single-sign-on.mjs`, `tests/integration/smoke/sessions.mjs`, `tests/integration/smoke/users.mjs`, and `tests/integration/smoke/sign-in-limits.mjs`: moved with their texts, their limits, and their asserts. The run has the same order.
- **What stays in** `tests/integration/smoke-suite.mjs`: the order of the run, the floor, the verdict, and the steps that have not moved. They, the read smoke, and the operations smoke still use the patched `fetch`.
- **Two lint rules** for the modules (`eslint.config.mjs`): no global `fetch`, and no `let` or `var` at the top of a module. A `const` that holds an object or a `Map` passed the second one, which the review fixes widen.
- **Types:** the seven new files are type-checked, and none is added to `scripts/typecheck-pending.json`. The JSDoc type of `parseAuditLines` names `onBehalfOf`, which the lines had already.
- `docs/testing.md` says how the suite is built, and `scripts/lib/smoke-context.test.mjs` and `scripts/lib/smoke-runner.test.mjs` hold it.

## What differs in the calls

Eleven calls carried the admin's token although a person at the sign-in screen makes them, and go without a session now: nine `POST /api/session/code/verify` of a first sign-in, one `POST /api/session/code`, and `GET /api/session/methods`. The step of the last one says that the app-api tells _anyone_ the ways to sign in, and called as the admin.

## Archi

Nothing ported.

## Validation

- **The smoke suite before and after,** each on a fresh smoke stack with Trilibre at `f1d63cd` (`origin/main`): 174 of 174 steps, none skipped, in both. A recorder outside the repository noted every call with its method, address, headers, body, caller, and status, and every assert that a step evaluated.
  - The names of the steps and their order are the same, and so are the 10,053 asserts, step by step, and the 3,476 calls.
  - Beside the eleven calls above, only what every run makes anew differs: IDs, generated passwords, the size of a zip, and the order of calls that run side by side.
- **The source before and after:** 432 asserts and 97 steps in both. 419 asserts are the same text but for the names of the addresses and limits, and 13 name a variable of the context.
- `pnpm check` passes: 7,339 unit tests in 429 files (2 skipped) and 32 performance tests.
- **Fifteen mutations** of the new parts in a disposable copy, each found by a unit test: a client that sends no credential, takes one of the call, or sends through the global `fetch`; a refused read that passes; mails read through the global `fetch`; the code of an earlier mail taken; a role or the admin that keeps its old token; a role without a session that calls all the same; a user who is no role signed in as one; a missing value always skipped, always failed, or `undefined`; a value that is not taken away; and the lint rules that miss the folder.
- Not run: the GUI tests, as nothing of the app-api or the web changes.

## Known limitations and follow-up

- The steps of the access to models, the matrix, the templates, the web, Trilibre, and the models are still in `smoke-suite.mjs`, with the patched `fetch` and variables of the module. The next pull requests of #322 move them, and the last one gives the measure scripts their shared module.
- `skip` after a failed step tells which value is missing, not which step should have given it; the failed step stands above it in the output.
