# Commit summary: the README and the status lines show the current state

Refs #102.

## Scope

Someone new to the project read the wrong state: the README still said iteration 1, and the development plan and the development agreements still called themselves proposals. This workset brings the status block and the roadmap of the README, the status lines of both documents, and the statements in them that were out of date in the same way up to the current state. The history of past iterations is left as it was, the references to the removed to-do file in the plan's iteration sections included.

The state was taken from the merged pull requests and the plan's result blocks: iterations 0 to 17 (pull requests #1 to #21), 20 (#43 to #46), and 20c (#47 and #48) are merged. The milestones on GitHub hold what is open: the performance plan and iterations 18, 19, 20b, 21, and 22.

## Changes

- **`README.md`:** the status block names the iterations that are done and what is still to come. The roadmap gets a column with the state per milestone, and a list of what is still to come, which says that it is not an order: no order between the milestones has been agreed.
- **`docs/development-plan.md`:**
  - the status line says that this is the plan in use and which iterations are done;
  - principle 5 and the two risks that spoke of the spikes and the measurement of iteration 4 as still to come are in the past tense, with where they ended;
  - section 6 was the starting point for iterations 2 and 4, and names ADR-0007 for the mapping of models.
- **`docs/development-agreements.md`:**
  - the status line says that the agreements are in force;
  - the purpose no longer says that WebArchi is still to become a web version of Archi;
  - the diagram engine is named as the decision it is, not as the outcome of a spike still to run;
  - the literal datatypes point to ADR-0007, as the data layer iteration is done;
  - the runtime is Node 24 LTS as it is now, with #91 for the move to Node 26 LTS;
  - "Proposed layout" is the layout: `archimate-io` no longer claims the exchange format, which is in `packages/exchange`, and `core` no longer claims the commands, whose stack is in `packages/editing`;
  - section 8 says which parts of the scope are done and which are still to come;
  - section 10 says that the login of iteration 20 has been rolled out, where it said that the preview had no sign-in until then;
  - section 13 marks iteration 1 as done and points to the README's roadmap.

No Archi sources are affected; nothing is ported.

## Validation

`git diff --check` is clean. The links to the README's roadmap and to ADR-0007 and ADR-0012 resolve to files and headings that exist. The layout was compared with `packages/` and `apps/`. Documentation only: no code, test, fixture, or contract changes, so existing smoke tests, round-trip tests, and golden images are not affected and no stack test was run, and no HealthyData commit applies. Markdown is outside `pnpm format:check` (`.prettierignore`).

## Known limitations

None within the scope of this issue.
