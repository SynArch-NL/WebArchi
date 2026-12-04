# Commit summary: the review fixes of the rule tests (#325)

## Scope

The agent's own review of pull request #378, the tests of issue #325, at its head `f1bb76d`. Ten candidate findings came from the reviewers, two of them twice from both angles; after the refutation eight hold (two P2, six P3) and none was refuted. They were posted as a comment review with an inline comment each. Six are fixed in this commit; two are other work and have issues of their own (#386, #387), linked from the test model and below. The workset still changes no runtime code of the product: it changes tests, the mutant script, and its documentation.

## The findings and what changed

1. **An interrupt did not stop the mutant run** (P2). Held: the script ran its tests synchronously, so its signal handlers never got a turn; an interrupt from the terminal ended the tests of the current mutant, which was then reported `killed` without a failed test, the next mutants ran, and the exit code was 0. A signal sent to the script alone waited for the end of the run. **Changed:** `scripts/mutants.mjs` runs the tests asynchronously in a process group of their own. An interrupt (`SIGINT`, `SIGTERM`, `SIGHUP`) ends that group (by force after five seconds), reports the running mutant `interrupted`, runs no further mutant, removes the temporary folder, and exits 130. The verdict comes from `judged` in `scripts/lib/mutants.mjs`: `killed` only when tests ran and at least one failed, `survived` when they ran and all passed, and every other end (no test ran, the command did not start, was ended from outside, took longer than fifteen minutes, or ended badly without a failed test) is an `error` of the run with its reason, exit 1. The baseline is judged the same way. Unit tests of `judged` over stand-in results, and of the report line of an interrupted mutant, are in `scripts/lib/mutants.test.mjs`. The header of the script and `docs/testing.md` say what it now does.
2. **The defect that the property test found had no issue, and the test model was shaped around it without saying so** (P2). Held: in a stored model that already breaks a relationship rule, the undo of an inverted or moved relationship is refused (`400 InvalidRelationship`), where ADR-0014 says that an inverse puts back what was stored. **Changed:** it is issue #386, a bug of the app-api, not of this workset. The header comment of `apps/app-api/test/rules-model.ts` says why each junction has one relationship and names #386, whose acceptance criteria give the model the rule-breaking junction back. No expected-to-fail test: the repository has none.
3. **A mutant run wrote vitest's results cache into the working tree's own `node_modules`** (P3). Held: the copy linked the whole root `node_modules`, under which vitest keeps the results of the last run, the file that orders the next `pnpm test` in the working tree. **Changed:** the copy has a `node_modules` folder of its own with a link per installed dependency and without the caches (`.vite`, `.vite-temp`, and the like), so the caches of a mutant run are the copy's. After the run of every mutant below, nothing under the working tree was newer than a marker set before it, `node_modules` included, and `git status` was unchanged.
4. **The test "are ordered by label first, and by place before the ID" could fail for neither half of its title** (P3). Held: the labels, places, and IDs of its nodes ascended together. **Changed:** the test is replaced by "the order of the nodes of a folder is by label first, then by place, and only then by ID", over three created elements whose label, place, and ID each give another order. Two mutants are added: `tree-order-id-first` (the ID asked before the label and the place, in the app-api's reader) and `tree-order-place-before-label` (the place before the label, in `packages/core`).
5. **The test "… and at a new target" gave the connection no new target** (P3). Held: the place at a new target after a gap was guarded by no test. **Changed:** that test is retitled for what it shows ("… and keeps its place at its target"), and a new test moves a connection away from the hub, which leaves the places 1, 2, 3 there, and back as a new target, where it takes 4. The mutant `position-connection-target-count` (the count instead of the highest plus one, at the target) is added.
6. **The reconnect that the property test draws never moves a relationship** (P3). Held as a gap of the property, not an unguarded rule: `model-connections.test.ts` tests that reconnect and its inverse by example. **Not changed here:** it is issue #387, together with the operation types that the property test does not draw (the first summary lists them).
7. **The normalised name on an exchange import was tested and listed for elements only** (P3). Held: the same rule for a relationship, the model, and a view survived the whole exchange package. **Changed:** `packages/exchange/test/import-rules.test.ts` reads one file whose model, element, relationship, and view each have a name with white space around and inside it, and asks for each name; three mutants are added (`exchange-relationship-name-not-normalised`, the second of the two identical lines, `exchange-model-name-not-normalised`, and `exchange-view-name-not-normalised`).
8. **A move or reparent to a given place that is taken was not tested** (P3). Held: both survived every test of the app-api. **Changed:** two tests in `positions-after-gap.test.ts`, a `move` and a `reparentComponents` with a given place, first one that a delete left free (kept as given) and then one that is taken (after the highest place); two mutants are added (`position-move-taken-place`, `position-reparent-taken-place`).

The ninth place where the app-api computes a new position, the specializations that a paste brings, was a limitation of the first summary and part of finding 2's notes. It is closed here, in 46 lines of test: a paste from a second model whose copied element has a specialization that the first model lacks, after a delete left the places 0 and 2 of the first model's specializations, gives the brought one the place 3. The mutant `position-paste-profile-count` is added. The pull request's description said "each of the eight places"; it now says nine.

## The mutants added

Line numbers are those of this commit.

| Mutant | Where | Change | Killed by |
| --- | --- | --- | --- |
| `position-connection-target-count` | `apps/app-api/src/models/operations.ts:5473` | the count for the highest plus one, at a new target | `positions-after-gap.test.ts`: "gives a connection that takes a new target the place after the highest one there" |
| `position-paste-profile-count` | `:4311` | the same, for a specialization that a paste brings | same file: "gives a specialization that a paste brings the place after the highest one of the model" |
| `position-move-taken-place` | `:3552` | a given place taken whether it is free or not | same file: "moves an element to a given place that is free, and after the highest place when it is taken" |
| `position-reparent-taken-place` | `:4996` | the same, into a diagram container | same file: "moves a diagram object into a container to a given place that is free, …" |
| `tree-order-id-first` | `apps/app-api/src/models/reader.ts:708` | the label and the place not asked | `tree-order-tie.test.ts`, both tests |
| `tree-order-place-before-label` | `packages/core/src/tree.ts:78` | the place before the label | `tree-order-tie.test.ts`: "the order of the nodes of a folder is by label first, then by place, and only then by ID" |
| `exchange-relationship-name-not-normalised` | `packages/exchange/src/exchange/import.ts:362` | the name as written | `import-rules.test.ts`: "a name in an exchange file of a relationship …" |
| `exchange-model-name-not-normalised` | `:251` | the name as written | same file: "… of the model …" |
| `exchange-view-name-not-normalised` | `:526` | the name as written | same file: "… of a view …" |

`position-connection-ends-count` is now killed by both tests of new connection ends; `tree-order-tie-by-id-reversed` by the first test of its file, as before. The list has 47 mutants.

## Archi sources

None ported. The names of the exchange import follow `XMLModelImporter` (`getChildElementText` with normalise), as the first summary says.

## Validation

- Targeted: `positions-after-gap.test.ts`, `tree-order-tie.test.ts`, `import-rules.test.ts`, `operations-undo.property.test.ts`, and `scripts/lib/mutants.test.mjs`: 5 files, 100 tests passed.
- `pnpm mutants`: 47 mutants, 47 killed, 0 survived, 0 not run (baseline 8 s, the whole run 131 s), each by the test written for it (the table above and that of the first summary).
- An interrupt of a run of two mutants after 2.5 s: `SIGINT` to the process group of the script, and `SIGTERM` to the script alone. Both times the first mutant was reported `interrupted`, the second did not run, the report said `1 mutants: 0 killed, 0 survived, 0 not run, 1 interrupted`, the exit code was 130, no temporary folder and no test process was left, and nothing under the working tree changed.
- `pnpm check`, after the last change to code or tests: passed (326 test files, 4667 tests passed and 2 skipped; the 6 performance files with 20 tests).
- Not run: the smoke suite and the GUI suite, since this round changes no code of the app-api or the web, no smoke step, and no GUI spec; no stack was started, so no HealthyData commit applies to this round (the first summary's smoke run used `f6071c6`). The preview is not updated: no runtime change.

## Known limitations and follow-up

- The undo of an inverted or moved relationship in a stored model that already breaks a relationship rule is refused: issue #386. Until it is fixed, the test model gives each junction one relationship.
- The property test of undo draws 28 of the 49 operation types, and its reconnect never moves a relationship: issue #387.
- A kill by `--packages` is only as good as the test that failed; under load, a test with a time limit can fail by itself, as the first summary says.
