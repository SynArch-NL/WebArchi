# Commit summary: the GUI suite runs in parallel and checks exports in the test (#232)

## Scope

Issue #232. The branch is `test/232-gui-suite-speed` from `main` at `a99bde2`, the merge of #231.

The pull requests' CI took about 33 minutes, of which the GUI suite took 29.8: 222 tests with one Playwright worker. On 2026-11-26 the user chose three of the agent's options:
- run the suite in parallel;
- check the flows' exports more cheaply;
- run only the touched flows locally, leaving the full suite to CI. That last one is the agent's way of working, not a change to the repository.

## Measurements

The setup of a flow on the smoke stack, measured once:
- an import of Archisurance: about 1.5 s;
- the old export check: about 2.4 s for the export, a second import into HealthyData, and its delete;
- the delete at the end: 0.85 s.

The check ran 51 times in 27 spec files.

The suite, measured on the development machine:

| | Wall time | The tests' time, summed |
| --- | --- | --- |
| One worker (before) | 28.5 min | 28.5 min |
| Four workers, the old check | 19.7 min | 76.3 min |
| Four workers, the check in the test | 11.4 min | 44.0 min |
| As built, three runs in a row | 16.8 to 17.8 min | — |

"As built" holds the work the earlier rows lacked:
- the part that runs alone, about 3 minutes;
- the export's way back into HealthyData in the projects `desktop` and `touch-phone`, about 3 minutes.

With four workers alone, each test took about 2.7 times as long: the workers share the smoke stack, whose HealthyData validates the whole graph at every write. The cheaper check removes a write and a delete from most flows, so most of the gain is the check's.

## Changes

- **The export check in the test** (`tests/gui/support.ts`):
  - `exportPassesTheChecker` reads the export as the app-api's import does before it stores. That is `loadArchimateFile` of `@webarchi/archimate-io`: the reading, Archi's compatibility, and Archi's model checker. `archiProblemsOf` answers what Archi finds wrong.
  - Only in the projects `desktop` and `touch-phone` (and their `-alone` ones) is the export also imported into HealthyData and deleted again, as every project did before. Every flow's export still makes that way once in a run. The touch flows on the tablet and the PC, which make the same edits again, are checked in the test alone.
  - The GUI tests depend on the workspace package (`tests/gui/package.json`, three lines of `pnpm-lock.yaml`).
- **Parallel workers** (`tests/gui/playwright.config.ts`):
  - **The workers:** four, or `WEBARCHI_GUI_WORKERS` (a number, or a share such as `50%`; anything else stops the run with a message). The files spread over them, and the tests of one file run in order.
  - **The test limit** is 90 s instead of 60: beside three other workers, the longest flows took up to 56 s.
  - **The two parts** (`tests/gui/run-suite.mjs`, `pnpm test:gui`). The parallel projects run first. Then the projects that end in `-alone` run with one worker, also when the first part failed, so a failure hides nothing of the other part. Each part has its own results and report (`WEBARCHI_GUI_PART`). Arguments such as a spec's name go to both parts, and a part without a test of them passes.
  - **What runs alone** (`desktop-alone`, `desktop-alone-tests`, and `touch-phone-alone`, `touch-tablet-alone`, and `touch-pc-alone`):
    - the flows that time the screen against reads they hold (`quick-edits`, `redraw`), whose reads came late in a parallel run, and the one test of another file that does so, tagged `@alone` (the resize during the read of a move in `diagram-editing.spec.ts`);
    - the flows that write users, passwords, and grants (`session`, `admin-users`, `access`, `read-only`, `live-updates`, `sso`, `touch-shell-account`).
  - **Why the user flows run alone:** every write of users and grants replaces one registry of the app-api, so two at once meet. Beside the other specs that write users and grants, a password change lost its three attempts (`CHANGE_ATTEMPTS`) and answered `ConflictingChange`. (An earlier version of this summary said that every import's owner grant writes the registry too. It does not: a new model's owner grant travels outside it, `apps/app-api/src/access/grants.ts`.)
- **Flows that assumed the whole stack was theirs:**
  - Two flows proved that a refused import stored nothing by the length of the whole list of models, which the other workers change (`exchange.spec.ts`, `import-results.spec.ts`). They now compare the models of the refused file's name (`modelIdsNamed`).
  - The export flow of `exchange.spec.ts` compared every model's ID before and after. It keeps that check and runs alone, tagged `@alone` (after the external review; see `commit-summary-gui-suite-speed-external-review-2.md`).
  - The library flow's clean-up deleted every model named "(new model)", which a parallel touch flow may be naming. It now deletes only its own.
- **The other configurations** (`compare:archi`, `measure:*`, WebKit's) run with one worker, as before.
- **A spec of the check** (`archi-check.spec.ts`):
  - it passes Archisurance;
  - Archi's model checker finds a relationship in the Business folder (`WrongFolder`);
  - the reading refuses an unresolved reference, and a file that is no model.
- **Documents:** `docs/testing.md`, "GUI tests", on the workers, the specs that run alone, and the check.

## The agent's review before the pull request

The agent's own review at high effort ran on the work before it was committed. Each finding was first refuted where possible:

1. **The library flow's clean-up deleted every "(new model)"**, also a parallel touch flow's. **Fixed:** it deletes its own model.
2. **The exchange export flow compared every model's ID.** **Fixed:** it runs alone with that check, after the external review found that the demo model's last change, the first fix, would not see a model that an export stored.
3. **The WebKit, compare, and measure configurations inherited the four workers.** Measurements and the WebKit account flow would run in parallel. **Fixed:** one worker each.
4. **The export check no longer took edited exports back into HealthyData,** which AGENTS.md does not allow ("without reducing their function or coverage"). **Fixed:** the projects `desktop` and `touch-phone` keep the import, so every flow's export makes that way once in a run.
5. **The projects that run alone depended on the parallel ones.** Playwright then ran the whole parallel suite before a single spec that runs alone, and a filter could not prevent it. **Fixed:** the two parts of `run-suite.mjs`, without dependencies.
6. **The patterns of the specs that run alone matched `/` only,** not a Windows path. **Fixed:** `[\\/]`.
7. **A failure in the parallel projects left the specs that run alone unrun.** **Fixed:** the second part runs anyway.
8. **`WEBARCHI_GUI_WORKERS` took any value.** **Fixed:** a number or a percentage, else a message.
9. **The spec of the check proved only "some problem".** **Fixed:** it checks the checker's `WrongFolder` and the reader's messages.
10. **The new paragraphs of `docs/testing.md` split the paragraph they were put in.** **Fixed:** they follow it.

## Validation

- **`pnpm check`** passed: 3193 unit tests, with 1 skipped, and the performance tests.
- **The full GUI suite** on the smoke stack (`pnpm test:gui`), with HealthyData at `origin/main` `f6071c6`, as built, three times in a row: 231 passed and 5 skipped each time (198 in the parallel part and 33 alone), in 1066, 1025, and 1006 s.
- **The runs on the way** found the flows that assumed the whole stack was theirs, and the tests that time reads:
  - an access flow that lost its attempts;
  - a time-out of 60 s;
  - the resize during a read.

  Each is fixed above. One run of the first build without its tail failed in `quick-edits` and in the clean-up after it.

## Known limitations and follow-up work

- **The access registry's contention is the app's own.** Under concurrent writes of users and grants, a write can lose its three attempts and answer "Another change … came in between". It was reported to the user, and may become an issue.
- The suite's time in CI will be measured on this pull request's run. The CI machine is the one measured here, shared with the other repositories' runs.
- A further cut: the export's way back into HealthyData in `desktop` alone, about 3 minutes. Every touch flow would then be checked in the test alone. That is the user's choice, as it gives up coverage.
