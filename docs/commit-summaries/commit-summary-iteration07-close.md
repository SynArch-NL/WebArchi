# Commit summary: iteration 7, the close

## Scope

Workset 11 of iteration 7, on the branch `iteration07`. It closes the iteration:

- the result in the development plan;
- the check of the acceptance;
- ADR-0013 for decision G;
- the full checks on a clean smoke stack;
- the state of work for the user.

The pull request, its review on GitHub, and the fixes of its findings follow this commit.

## Main changes

- **`docs/development-plan.md`:** the result of iteration 7:
  - what was delivered;
  - the acceptance with its evidence;
  - the findings that the refinement did not foresee;
  - the deviations from the plan;
  - what iteration 8 inherits.
- **`docs/adr/0013-ui-language.md`** (new, Proposed): decision G, the language of the interface.
  - It proposes English, as Archi and ArchiMate are, with the i18n structure that iteration 7 built.
  - A second language would be an addition: a catalogue with the same keys, translations of Archi's generated texts, and a language choice.
  - The user decides.
- **`docs/adr/README.md`:** ADR-0013 in the index.
- **`docs/development-agreements.md` §12:** decision G points to ADR-0013.
- **`docs/todo.md`:**
  - workset 11 done;
  - waiting for the user: decision G, the pull request, the first run of the GUI tests in CI, and the reference exports, which iteration 8 needs;
  - the next step is the refinement of iteration 8 after the merge.

## The acceptance of iteration 7

| Criterion | Evidence |
| --- | --- |
| GUI slices according to the protocol | Every screen part followed the protocol (development agreements §11): screen intent, contract matrix, app-api slice, recorded fixtures (typed by the generated client), component tests, and GUI tests. The commit summaries of worksets 4 to 9 record each step. |
| Tree and properties show Archisurance completely | The read smoke checks every folder, concept, relation, view, and tree path of the demo model and the kitchen sink against their files. The properties panel shows those read models, and the GUI tests open the model, folders, concepts, a relationship, and views. |
| Search results equal Archi's for the same searches | The app-api applies the criteria of Archi's `SearchFilter`. The reader tests and the read smoke check the matches against the file, in the order of the tree. Regular expressions use RE2 syntax, a recorded deviation. |
| Visual check and Playwright tests on desktop | 19 GUI tests on desktop Chromium, with the screens in light and dark theme and the library on a phone as screenshots. |

## Validation

The run of workset 10 on the same code. This commit changes documentation only; `git diff --check` is clean.

- **`pnpm check`:** passed with 857 tests:
  - the generate check (the metamodel, both clients, the icons, and the hints);
  - typecheck, lint, and format;
  - dependency rules (270 modules);
  - tests and performance.
- **Integration smoke:** 42/42 steps passed on a fresh smoke stack, with HealthyData at `main` `a896b3c` (`pnpm healthydata:check`: preview and test OK).
- **GUI tests:** 19/19 passed on that stack.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept.
- **HealthyData:** `main` `a896b3c`.

## Known limitations and follow-up work

- **Decision G waits for the user.** Until then the interface is English.
- **The GUI tests run in CI for the first time** with the pull request of this iteration.
- **Iteration 8** brings the complete rendering of views, label expressions, the dimming by viewpoint in a view, the measurement of opening a view, and the comparison with Archi's reference exports.
