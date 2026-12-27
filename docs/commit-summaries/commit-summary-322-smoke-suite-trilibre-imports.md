# Commit summary: the rest of the smoke suite's steps are modules, and Trilibre has a caller of its own (#322)

Refs #322: the first two points of part 3 of the split of `tests/integration/smoke-suite.mjs`. It builds on `docs/commit-summaries/commit-summary-322-smoke-suite-access.md`; the issue holds the plan of the rest.

## Scope

- The 51 steps that were still in the suite move into modules, with the context and its clients in place of variables of the suite and the patched `fetch`. `tests/integration/smoke-suite.mjs` holds the order of the run, its floor, its verdict, and the result file, and no step.
- The test scripts are a caller of Trilibre in the context, by the rules of the other clients.
- The read and the operations smoke still call through the patched `fetch`, with the reader's and the editor's token. Their clients, the end of that patch, and the label oracle of the read smoke are the next pull request: with them this one would be too large to judge as a whole.
- No step is added, removed, or renamed, and nothing of the app-api or the web changes.

## Changes

- **New modules** under `tests/integration/smoke/`, with the steps' texts, limits, and asserts as they were:
  - `healthydata.mjs`: the revision of Trilibre, whom it lets in, and how it reaches PostgreSQL;
  - `dataset.mjs`: its contract, the installed profile, the dataset against the shapes at three moments, and its audit log;
  - `app-api.mjs`: the readiness, the contract, and the metamodel of the app-api, and a model that is not there;
  - `imports.mjs`, `exchange.mjs`, and `refusals.mjs`: the import and the export of a model file, the exchange and CSV files, and what the app-api refuses;
  - `web-container.mjs`: the three steps that ask the web from inside its container.
- **The step of the deletes** and the export of an exchange file are in `models.mjs`.
- **`scripts` of the context** calls Trilibre with the client certificate of the test scripts, asked anew at every call. A client refuses a call that brings a certificate, as it refuses a header that says who calls. The certificate goes to Trilibre alone, and no user's session goes there.
- **`fetchWithOwnCredentials`** is for three checks: which credentials Trilibre takes, the certificate beside a bearer credential, and the installer's own reading of the profile. Each names its credential at the call. It goes to Trilibre only.
- **What the steps share** goes through `shared`: what Trilibre says that it enforces, the fingerprint of the certificate that it refuses on purpose, and the two imported models, which the suite kept a second time.
- **Types:** the new modules are type-checked, and three shared helpers under `scripts/lib/` say what they take. The suite itself stays in `scripts/typecheck-pending.json` for three lines on the patched `fetch` and the two smokes.
- **`.dependency-cruiser.cjs`:** the one listed import of `reference-models.ts` moves with its step from the suite to `imports.mjs`.
- **The IDs of the imported models** for the read and the operations smoke are looked up by a function of the suite, between the steps, until those take the context.
- **Unit tests:** `scripts/lib/smoke-testing.mjs` gives the three test files one context. New tests cover the scripts' client, the steps of the deletes, the imports without a model, and that the suite runs every function of its modules once and no step of its own.
- `docs/testing.md` lists the modules, says who calls Trilibre, and what is still to come.

## What differs

- **One call has another caller.** The step on the client's address behind a proxy asks for a route that the app-api answers `404` to anyone. From inside the container it asked without a session, and from the host with the admin's, which the patched `fetch` added. It asks without a session everywhere now.
- **Two steps no longer pass over nothing.** The list and the exports of the imported models went by what was imported, so they passed when neither import had. They say which model they miss now.
- **A step without what Trilibre enforces** is skipped after the step that failed to ask it. It failed with a second error before.

## Archi

Nothing ported.

## Validation

- **The smoke suite before and after,** each on a fresh smoke stack with Trilibre at `337f3a1` (`origin/main`): 174 of 174 steps, none skipped, in both. A recorder outside the repository noted every call with its method, address, headers, body, caller, certificate, and status, and every assert that a step evaluated.
  - The names of the steps and their order are the same, and so are the 3,476 calls, step by step and with their status. One has another caller, the one named above.
  - The asserts are the same step by step, 10,052 before and 10,048 after: three steps on the client certificates have one fewer, that the scripts have a certificate, and the second export of the kitchen sink one, that it was imported.
  - After that run one thing changed: the suite looks the two imported models up by a function of its own, in place of a method of `shared` that did the same. The suite's run in CI covers it.
  - Only what every run makes anew differs: IDs, codes, generated passwords, the size of a zip, the order in which the read smoke asks for versions, and the order of calls that run side by side.
- **The source before and after:** 104 steps with the same names, and 453 asserts before, 451 after, of which 450 are the same text. One now takes the value from a helper; that the scripts have a certificate is an error of their client, and that the kitchen sink was imported is said by `shared`. Every step keeps its time limits: eight of the 112 in the source are the ones of `callJson` and `postJson` now.
- `pnpm check` with `CI=true` passes: 7,524 unit tests in 432 files (2 skipped) and 32 performance tests.
- **31 mutations** of the changed parts, each found by a unit test, lint, the type check, or the dependency rules. Among them: the certificate that is not presented, asked once, or taken to the app-api; a session taken to Trilibre; a call with credentials of its own that goes elsewhere; a delete that is refused, a model that stays, or a demo model that is gone; a list or an export that passes without an imported model; a part of the run that is left out or runs twice; and a step in the suite itself.
- Not run: the GUI tests, as nothing of the app-api or the web changes.

## Known limitations and follow-up

- The read and the operations smoke have no client yet, and the suite reads outside a step whether their models are there. The next pull request of #322 gives them the reader's and the editor's client, takes the patched `fetch` out of the suite, and gives the read smoke a label oracle that does not import the app-api's own function.
- The last one gives the measure scripts their shared module.
