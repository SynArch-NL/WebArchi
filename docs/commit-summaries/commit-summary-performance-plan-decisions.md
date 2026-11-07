# Commit summary: the decisions of the performance plan recorded

## Scope

Documentation only, on the new branch `docs/performance-plan-decisions` from `main` at `7950dbc` (the merge of #56), created at the user's request on 2026-11-07. After the plan was merged, the user took the two decisions that its review had left open and asked how the decisions were kept; they were only in the conversation. This commit puts them in the repository.

## Changes

- `docs/performance-plan.md`, section 6: decision 10 is **yes** (when the app-api refuses an edit of a view, or its outcome is not known, the edits of that view that wait behind it are dropped with one message, and a gesture under way ends, instead of being sent on a state that never existed); decision 11 is **weighed after phase B is built** (an operation key that the app-api remembers, so that an answer that was lost can be asked for again); decision 4 is confirmed, with the note that no second instance of the app-api is planned and that the condition with F1 is for a future setup. The heading and the opening paragraph say so; B1 no longer calls decision 10 proposed.
- `docs/todo.md`: the workset and its branch; the plan's workset as merged through #56; the four findings of the last review round of #56, which the user left for the build, named with the worksets that take them up (B1, F1, F2, D1) under the plan's phases; decisions 10, 11, and the confirmation of 4 under "Decisions taken" and gone from "Waiting for the user"; the next step; the date.

## Archi sources

None.

## Validation

- `pnpm format:check` passes.
- No stack run: no code, configuration, test, or fixture changed.

## Limitations and follow-up

- The four findings are recorded by their substance; their text is in the threads of pull request #56.
