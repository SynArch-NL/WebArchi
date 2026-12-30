# Commit summary: fixes of the review of a change while a model opens (#656)

Refs #656. The review of pull request #684, of [a change that someone else makes while a model opens](commit-summary-656-change-while-opening.md), had six findings, all at P3. None could be refuted, and all are fixed.

- **A first read that held the change known first was taken for one that misses a change,** once the stream had told of a later one: everything was read again for nothing. `KnownChange` keeps the change that was known first, and a read that holds it misses nothing, as one that began later. What came after it, the stream tells, which has the reads under way that it concerns made again.
- **A refusal named no last change.** The view of a model that opens could be answered `404` from before someone else brought it back, and stayed reported as gone, as on `main`. A `404` for an object that the model does not have names the last change now, by the state from which the read began, so the refusal is compared as any first read. The classic shell then shows the view. The touch shell closes a view that is not there, says so, and offers the list, which has the view again; it did so before.
- **The contract named the header at the `hello` only,** and said there that each read of an opening model has it. The `304` of each conditional read says it now, and the `hello` speaks of those.
- **The list of headers that CORS exposes** in `docs/testing.md` lacked the new one.
- **No test held the header on a `304` to `If-None-Match: *`.** One does now.
- **The alternative not chosen** would change seventeen routes, not eighteen: the read of the model has its last change in the body already.

A short second review of these fixes had two findings, both on texts that said more than holds of the answers that name the change; they are corrected here.

## Archi

Nothing ported.

## Tests

- `knownChange.test.ts`: a read that holds the change known first, after the stream told of two more.
- `changeWhileOpening.test.tsx`, in both shells: such a read while the stream tells of a change that does not concern it, with no read made again; and a read under way from before a change that the `hello` finds, which is made again. In the classic shell: a view that someone else brings back.
- `conditional-reads.test.ts`: the header on a `304` to `*` and on a refused view, and none for a model that is there no more.

Without the change known first, three of these fail; without the header on a refusal, or with one for a missing model, one each.

## Validation

- `pnpm check`: 9,844 tests passed (4 skipped), and the 32 of the performance suite.
- The smoke suite and the GUI suite run in the pull request's CI. The first commit had the smoke suite on a smoke stack with Trilibre `main` at `fd524bf`: 174 of 174 steps.

## Known limitations

Those of the first commit summary.
