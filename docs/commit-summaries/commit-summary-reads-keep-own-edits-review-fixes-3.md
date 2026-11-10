# Commit summary: the second round of the second review on the reads that keep the user's own edits

## Scope

The two findings of the second, independent review of pull request #110 (issue #69) on its head `795883b`. One fixed, one refuted and recorded.

## The review and its outcome

1. **An ARM question of a dropped preparation stayed open** (`ViewEditor.tsx`). When an edit of the view was refused, or its outcome was not known, while a later move or creation waited for ARM's answer, the generation moved on and the preparation counted as dropped, but its guard lasted until the user answered a question that no longer mattered; meanwhile the fresh read was dropped and the view stayed frozen. Not refuted; fixed: dropping the waiting edits closes an open ARM question with no relationship chosen, so that the preparation ends, hands nothing over, and its guard ends with it.
2. **An undo or a redo runs without the view's guard** (`command-stack.ts`). Refuted, stays: the guard keeps a read from taking an edit off the screen that the engine shows before its answer; an undo or a redo shows nothing before its read, so no read can undo what it shows, and the reads after two quick history steps are ordered by `readAgain`, which starts a read under way again after a later answer. A gesture made after a history step is guarded by itself, and the versions it expects meet a conflict when the step changed them (ADR-0014). The history entry therefore keeps no group.

## Archi sources

None.

## Validation

On the `webarchi-smoke` stack, rebuilt from clean in one stack session and taken down afterwards, with HealthyData `main` `5cd8efb`: the six flows of `quick-edits.spec.ts`, `arm.spec.ts`, and `diagram-editing.spec.ts`, 20 of 20. The unit tests of the web's views and ARM pass, as do `pnpm lint`, `pnpm format:check`, and the typecheck. The other suites ran on the commits before; this one changes the closing of an ARM question.

## Limitations and follow-up

- Issue #107 builds the flow of a read that arrives while ARM's question is open, with the question dropped by a refusal before it.
