# Commit summary: the smoke suite's steps of the access, the templates, and the web are modules with a client per caller (#322)

Refs #322: the third of its pull requests, and the second of the split of `tests/integration/smoke-suite.mjs`. It builds on `docs/commit-summaries/commit-summary-322-smoke-suite-modules.md`; the issue holds the plan of the rest.

## Scope

- 25 of the 76 steps that the suite still held move into modules, and the access matrix and the event streams, seven steps in files of their own, take the context with its clients in place of tokens and a mark for a call without a session.
- 51 steps are left in the suite. Three of them belong to the web, which this part of the plan names as a whole: the rate of the session routes, the client's address behind a proxy, and what the logs hold of an import. They ask the web from inside its container and read its logs. With them the pull request would be too large to judge as a whole, so they follow in the next one.
- No step is added, removed, or renamed, and nothing of the app-api or the web changes.

## Changes

- **New modules** under `tests/integration/smoke/`, with the steps' texts, limits, and asserts as they were:
  - `access.mjs`: what the admin lets the reader and the editor do before the read and the operations smoke, the grants of a model that a user creates or imports, and the admin's takeover;
  - `matrix-model.mjs`: the model that the owner shares with the reader and the editor;
  - `models.mjs`: the import and the export of a model as any caller, the models that the last steps delete, the model files, and the step of a new model;
  - `templates.mjs` and `web.mjs`.
- **The access matrix** is `tests/integration/smoke/access-matrix.mjs` now and calls through the client of each role. Its calls stay in `tests/integration/access-calls.mjs`, a table that takes no context.
- **The event streams** are `tests/integration/smoke/model-events.mjs`. The model and the two open streams go through `shared`. What a failed step leaves behind is ended after the steps, as the `finally` around them did.
- **The clients** have `getText`, a read of anything but JSON, and `callJson`, a call of any method that JSON answers, within the limit of a write. The suite had both as functions of its own.
- **`withdraw` of `shared`** answers the value that it takes away, for a clean-up that does not know whether the step before it got that far.
- **Eleven checks at the head of steps** (`skip('no matrix model')` and the like) are gone. The step says through `shared` or the client what it misses. Two steps of the matrix and four of the event streams were left out without a word when their model was missing; they are reported as skipped now, or fail when no step failed before them.
- **Types:** the event streams leave `scripts/typecheck-pending.json`, which holds 46 files now, and the new modules are type-checked.
- **Unit tests:** `scripts/lib/model-events.test.mjs` is new and runs the five steps of the event streams over a small app. `scripts/lib/access-matrix.test.mjs` runs the matrix over the context, and `scripts/lib/smoke-context.test.mjs` covers the new parts of the clients and the models.
- `docs/testing.md` lists the modules and says what is left in the suite.

## What differs in the calls

Nothing: every call goes to the same address as the same caller as before. No call of these steps turned out to be made as somebody else than its step says.

A file of the web is asked for without a session and what is under `/api` as the admin, as before. The suite's `fetch` told the two apart by the address; `web.mjs` says it in one place, `callerOf`.

## Archi

Nothing ported.

## Validation

- **The smoke suite before and after,** each on a fresh smoke stack with Trilibre at `337f3a1` (`origin/main`): 174 of 174 steps, none skipped, in both. A recorder outside the repository noted every call with its method, address, headers, body, caller, and status, and every assert that a step evaluated.
  - The names of the steps and their order are the same, and so are the 3,476 calls, step by step and caller by caller.
  - The asserts are the same step by step, 10,053 before and 10,052 after: the step on compression has one fewer, that the kitchen sink was imported.
  - Only what every run makes anew differs: IDs, codes, generated passwords, the size of a zip, the order in which the read smoke asks for versions, and the outcome and the order of calls that run side by side.
- **The source before and after:** 104 steps with the same names, and 454 asserts before, 453 after. 441 are the same text but for the names of the addresses and limits, and 10 only name another variable. Three asserts that the kitchen sink was imported are gone, as `shared` says it. Two new ones say that its file holds an image, where the type check asks for it.
- `pnpm check` passes: 7,393 unit tests in 431 files (2 skipped) and 32 performance tests.
- **36 mutations** of the changed parts, each found by a unit test, lint, or the type check. Among them: a call without its time limit or within the wrong one; a stored model that is not kept for the last steps; a value that `withdraw` leaves or does not answer; a matrix that calls as another role, signs nobody in again, or changes a role's own user; a stream that stays open or a model that stays after a failed step; a stream that loses a message; and a step that calls the global `fetch`.
- Not run: the GUI tests, as nothing of the app-api or the web changes.

## Known limitations and follow-up

- The steps of Trilibre, of the app-api's basics, and of the imports and exports, the three of the web above, the clean-up, and the audit are still in `smoke-suite.mjs`, with the patched `fetch` and variables of the module. The next pull request of #322 moves them and gives the read and the operations smoke a client; the last one gives the measure scripts their shared module.
- Until then the two imported models are kept twice: in the suite's own `imported`, for the steps that have not moved, and in `shared`.
