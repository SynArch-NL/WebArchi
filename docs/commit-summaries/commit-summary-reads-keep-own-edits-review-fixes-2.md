# Commit summary: the fix of the second review on the reads that keep the user's own edits

## Scope

The one finding of the second, independent review of pull request #110 (issue #69) on its head `40703ca`. Checked against the code before it was kept; not refuted; fixed here.

## The review and its outcome

**The start of a read was looked up per view, not per answer** (`apps/web/src/api/queries.ts`, `ViewEditor.tsx`). The editor read the start of the view's latest completed read when its effect ran; a later read that completed between the render of an answer and that effect would have lent its start to the earlier answer, and a read older than the user's own edits could have been shown. The start is now kept with the time at which each read's answer was recorded, and the editor asks for the start by the answer's own time (`dataUpdatedAt`), which belongs to the render it handles. A unit test in `queries.test.ts` shows that an earlier answer's time still gives the earlier read's start after a later read completed.

## Archi sources

None.

## Validation

On the `webarchi-smoke` stack, rebuilt from clean in one stack session and taken down afterwards, with HealthyData `main` `5cd8efb`: the six flows of `quick-edits.spec.ts` and `diagram-editing.spec.ts`, 17 of 17; `pnpm measure:drag`, no jump and the right end in S2 and S3. The unit tests of the web's queries and views pass, as do `pnpm lint`, `pnpm format:check`, and the typecheck. The other suites ran on the commits before; this one changes how the editor finds the start of a read.

## Limitations and follow-up

None beyond those of `commit-summary-reads-keep-own-edits.md`.
