# Commit summary: the second review fixes of the relationships after edits (#609)

The own review of the first round's fixes for #609. Five findings stood after the check of each: three P2 and two P3. All are fixed here. The review found no fault in what a gesture waits for, and that is unchanged.

## Scope

Three findings are about tests that were missing. One is about a read too many: a gesture right after an edit that changed a relationship had the panels read at once, and then again after the edits. One is about the documents that did not have that exception.

## Main changes

- **A gesture reads anew itself, and marks nothing for the panels.** `relationshipsStored` of `apps/web/src/editing/EditingContext.tsx` answers whether an edit changed a relationship that is not read again yet. If so, the gesture reads the relationships that it goes by with `readAnew` (new, in `apps/web/src/api/queries.ts`). That takes no data from before, and starts a read that is under way again, as it may have begun before the edit. The reads of the panels come once, after the edits, as before #609.
- **The stored view of the tests** (`apps/web/test/storedView.ts`) answers 404 for a relationship that was deleted, as the app-api does, and can give a relationship a specialization.

## Findings

1. No test dropped a relationship itself right after its delete or its turn (P2, review2-1): two tests do.
2. No test held that a drop reads in its turn and not at the drop (P2, review2-2): a drop now comes behind a delete that waits in the view, behind a nesting for which ARM still reads.
3. The development agreements, the performance plan, and the header of `EditingContext.tsx` did not have the exception for the panels (P2, review2-3): the exception is gone, so C2 of the performance plan holds again as it is. The agreements and the header now say that a gesture reads what it goes by itself. ADR-0014 says how.
4. The panels read twice (P3, review2-4): see above. A test holds that the Properties read nothing while the gesture is prepared, and once after it.
5. Three parts of the shared `relationshipFor` had no test (P3, review2-5): the touch shell's `⊕` to an element that the view does not show, with a relationship in reverse; the specialization in the label of the New Connection question; and the specialization of a new relationship.

## Tests

- `apps/web/test/relationshipsBefore.test.tsx` has 43 tests, from 38, and `touchConnectDropped.test.tsx` has one more.
- The mutations that the findings name each fail a test on the sources from before this commit: the reads of concepts not marked, a drop that reads at the drop, the ends not swapped, no specialization in the label, and none for the new relationship.
- On the sources of this commit these fail a test: a dropped relationship, or a dropped element, taken from the cache; a read under way taken as the answer; no edit, or every edit, that has the relationships read anew; an Undo that does not; a move out that takes what was read; the reads of the panels started with the gesture; and all the reads let go then.

## Validation

- `pnpm check`: green. Unit suites: 440 files, 7,934 tests passed and 2 skipped; performance suite: 7 files, 32 tests.
- No smoke run: only the reads of the panels changed. The smoke suite and the GUI suite run in the pull request's CI.

## Archi

Nothing ported.

## Known limitations and follow-up

- While the reads after the edits are held, each further gesture reads the relationships that it goes by again, also when the one before it did. It is one small read for each concept, and ends with the first pause.
- The other limitations are in the summary of the first round.
