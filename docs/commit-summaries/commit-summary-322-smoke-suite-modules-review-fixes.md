# Commit summary: the review fixes of the smoke suite's modules (#322)

The own review of pull request #614: two reviewers, one for correctness with the tests, one for the rules of the repository, security, and the documentation. A second agent tried to refute each finding. Seven findings hold, one P2 and six P3, and no candidate was refuted. All seven are handled.

## Scope

The modules of the smoke suite have rules that the steps still to move must keep: a step gives a value to a later one through the context, and calls through the client of its caller. The checks behind those rules let through what they are there to stop. This change closes that. It changes no step, no call, and no assert.

## Main changes

- **State beside the steps (P2).** The lint rule refused only a `let` or `var` at the top of a module, while the suite keeps its state in a `const` with an object, an array, or a `Map`.
  - The new rule `webarchi/no-state-beside-steps` (`scripts/lib/lint-rules.mjs`) holds the top of the modules and every function that runs steps. Beside the steps stands only a `const` with a literal, a function, a name for something else, or an `Object.freeze` of those.
  - It also refuses the variable of a function that one step writes and a later one reads, an exported `let`, and the answer of a call.
  - `JSON_HEADERS` and the names of the credential headers are frozen for it.
  - It does not see a step that writes into an object that something else made. `docs/testing.md` says so, and leaves that to the reviews.
- **The global `fetch`** is refused by the name `global` too, beside `fetch` and `globalThis`.
- **The floor of passed steps is 174,** the number of steps of a run, and was 158. A unit test counts the steps in the source and compares, so a step that comes or goes changes the floor in the same change. A failed step is no longer also told as one that is missing.
- **The shared helpers of `scripts/lib/` have no default `fetch`.** Nine functions fell back on the global one, which may carry the admin's session. The caller passes it now, a lint rule holds that for new helpers, and the types ask for it in the files that are type-checked. Only `scripts/lib/app-api-session.mjs`, which puts the session into the global `fetch`, may name it.
- **A credential goes to the app-api and the web only.** A client refuses to take its token or cookie to another origin. A call without a credential may go anywhere, as the sign-in through the provider needs.
- **The time limit of `getJson` and `postJson`** has a test.
- **`docs/testing.md`** names all eight routes that need no session.

## The summary of the first commit

- Its sentence about the lint rules said that no variable of the module that a step could write passes. It says now what that rule refused.
- Its sentence that the issue holds the plan of the rest is right since the plan stands there.

## Findings not fixed

None.

## Validation

- **CI on `main`** passes the same number of steps: 174 of 174 at `cca3351` (the daily run of 2026-12-27) and 174 of 174 in the last run of pull request #611, which is the `main` that this branch starts from. None was skipped, so the floor can be the number of steps.
- **The smoke suite,** once on a fresh smoke stack with Trilibre at `f1d63cd` (`origin/main`): 173 of 174 steps passed, none was skipped, and one failed. The steps and their order are those of the run before.
  - The step that failed is "the dataset still conforms to the shapes after the imports and edits". Trilibre's validation of the whole dataset ran into the limit of 10 s for a read.
  - This change does not touch that step. The full check ran beside the suite at that moment. In the two runs of the first commit the same step took 8.9 s and 9.8 s, and in CI it takes 3.7 to 3.9 s. So load is the likely cause, but no second run has shown that.
  - The suite runs again in the pull request's CI.
- `pnpm check` passes: 7,346 unit tests in 429 files (2 skipped) and 32 performance tests.
- **31 mutations** in a disposable copy are each found: 28 by a unit test, two by lint, and one by the type check. Among them:
  - a credential that goes to another host or port, and a read or a POST without its time limit;
  - a floor of 173, and one step more with the floor as it was;
  - a helper that falls back on the global `fetch`;
  - each part of the new lint rule loosened, and each part made too strict.
- Not run: the GUI tests, as nothing of the app-api or the web changes.

## Known limitations and follow-up

- A step that a branch beside this one adds to the suite needs the floor raised when the two meet; the unit test says so.
- The steps that still have to move keep their state in variables of `smoke-suite.mjs`, where the rule does not hold yet. The next pull requests of #322 move them.
