# Commit summary: the third round of the second review on the reads that keep the user's own edits

## Scope

The one finding of the second, independent review of pull request #110 (issue #69) on its head `7b0680f`. Checked against the code before it was kept; not refuted; fixed here.

## The review and its outcome

**A read that began just before an answer could get the answer's time** (`packages/editing/src/view-reads.ts`, `apps/web/src/api/queries.ts`, `EditingContext.tsx`). The start of a read and the answer of an edit were both times of the page's clock, and the gate took a read as fresh when it did not begin before the answer; a clock whose resolution gives both the same time would then have shown a read older than the user's own edit. The two are now one order of events, a counter in `queries.ts` (`nextEventSequence`) that the view's read takes at its start and the editing context at an answer: two events never share a number, and the gate's comparison stays strict. `ViewReads` itself takes any growing numbers; its tests use their own clock. The test of `viewReadStartOf` compares against marks of the same counter.

## Archi sources

None.

## Validation

On the `webarchi-smoke` stack, rebuilt from clean in one stack session and taken down afterwards, with HealthyData `main` `5cd8efb`: the six flows of `quick-edits.spec.ts` and `diagram-editing.spec.ts`, 17 of 17; `pnpm measure:drag`, no jump and the right end in S2 and S3. The unit tests of the editing package and of the web's queries and views pass (173), as do `pnpm lint`, `pnpm format:check`, and the typecheck. The other suites ran on the commits before; this one changes what the gate compares.

## Limitations and follow-up

None beyond those of `commit-summary-reads-keep-own-edits.md`.
