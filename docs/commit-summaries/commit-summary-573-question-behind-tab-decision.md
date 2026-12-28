# Commit summary: the decisions on a question behind another tab, and the notice of a dropped text (#573)

The owner decided two things on 2026-12-28, both as this pull request does already, so only their record changes:

- **How the user learns of a question in a view behind another tab:** by a message that names the view, with a button that shows it, and by the title of its tab.
- **When the user sees what they make in the view in front meanwhile:** at once, and not after the answer. The view that asks keeps the scene of its question, and a change by someone else to what the question is about is a conflict.

The merge of #571 brings its last state.

## Scope

- `docs/adr/0014-operations-api.md` names both decisions, and `docs/performance-plan.md` (C2) has the exception to the reads that wait.
- The merge of #571: a field tells what it holds, so that a notice can say what was dropped. The text fields follow the shared rule of `apps/web/src/model/appliedValue.ts` since #573, so for them too what they hold is asked of that rule (`changes`), as the number fields and the swatches do.

## Tests

`apps/web/test/appliedValue.test.tsx` has three more tests for each of the three kinds of field, made with the merge. The value from before an edit that is not read yet applies as the user goes on, and is told of when it is dropped. A value that was applied already is not told as dropped. With the rule that the text field had on the branch of #571, each of the three fails for the text field.

## Validation

- `pnpm check`: green on the merge commit. Unit suites: 439 files, 7,886 tests passed and 2 skipped; performance suite: 7 files, 32 tests. After it only documents changed.
- The smoke suite and the GUI suite were not run again on the merge; the pull request's CI runs them. The last runs, with Trilibre `main` at `337f3a1`, are in the third review fixes here and in the summary of the notice of #571.

## Archi

Nothing ported.

## Known limitations and follow-up

As in the third review fixes.
