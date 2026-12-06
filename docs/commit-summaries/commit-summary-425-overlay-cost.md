# Commit summary: a compound's later operations read the earlier ones' changes at the cost of what they read (#425)

## Scope

Issue #425, found in the review of pull request #422 (#359). A compound operation builds each of its operations against the state that the ones before it leave, by reading through the overlay of their pending change (`apps/app-api/src/models/overlay.ts`, ADR-0014). Every read walked the whole pending change: a read of a subject's triples or of a predicate walked every insert, and every search walked every deleted ID and every insert to find the subjects that the change alters, then walked every insert again for each of those subjects. So a later operation's search cost the square of what the earlier operations had written, and a compound of a large restore and a few small ones grew with the square of its items: the review measured `[restore 4,000, restore 1]` at 2.8 s of the app-api's own time, against 155 ms for the restore alone.

## Changes

- `apps/app-api/src/models/overlay.ts`: the inserts are kept by subject, by predicate, and by predicate and object (`TripleIndex`, each in the order of the inserts), and the subjects of the deletes as a set, kept as the deletes are applied and as reads tell the subjects of deleted IDs. A read of a subject visits that subject's inserts, a read of a predicate that predicate's inserts. A search takes the subjects that HealthyData found and the change alters, plus the subjects with an insert that matches one of its patterns (a subject that HealthyData did not find can match after the change only through such an insert, since a delete only takes triples away), and checks those by their triples after the change; it no longer walks every subject that the change alters. An insert that a later operation deletes again leaves every index. The answers are the same sets of subject graphs; the order of the altered subjects among them follows the search instead of the order of the change, which no caller relies on (HealthyData gives no order either).
- The overlay counts the pending triples that its reads visit (`Overlay.visited()`), its own work, for the test below.
- A search now also leaves out a deleted triple of a subject that the overlay learns of only from that search's answer: the subjects that the change alters were computed before the answer was read, so such a subject came back with its deleted triple. Changes are built against the overlay's own reads, so this did not happen in the compounds of today; the unit test holds it.
- `apps/app-api/test/operation-work.test.ts`: a compound of a restore of n actors and k restores of one actor, as a dry run through the route; the pending triples that the overlays visit for four times n, and for four times k, stay below six times those for n = 250 and k = 5. Measured 17,664 visits for (250, 5), 70,164 for (1,000, 5), and 72,744 for (250, 20): about 4 times each. With the overlay of `main`, counted at the same places, they were 3,869,994 and 60,476,994 (15.6 times), and the test fails. (Corrected in the review fixes: this commit's test did not fail when a read of a subject walks every insert again, since the count saw only the walks over the indexes, and it grew n and k one at a time only; `commit-summary-425-review-fixes.md`.)
- `apps/app-api/test/overlay.test.ts` (new): the overlay's reads over HealthyData in memory: a stored subject that an insert moves is found by its inserted and its stored triples (fails when a search looks only at the inserts matching its last pattern; corrected in the fixes of the second review: since the first review's fixes this case reads the moved subject first, so it no longer tells that apart, and the tests of the most selective pattern and of a subject that no read returned hold it, `commit-summary-425-review-fixes-2.md`); a new subject is found by its inserts alone through each read; an insert that a later change takes out again is read by none of the reads (fails without its removal from the subject or the predicate index); a deleted triple of a subject that only a later search returns is left out (fails with the overlay of `main`).
- `docs/adr/0014-operations-api.md` (the compound) and `docs/testing.md` (the unit test that counts work) say so.

## Comparable places

- Every compound reads through this overlay: `buildCompound`, a paste, and a reconnect within a compound, so all three get the indexes.
- `buildCompound` and the paste gather the inverses with `unshift`, which moves the inverses gathered so far; a compound holds at most 1,000 operations, so that walk stays small, and it is left as it is.
- The model's last change, which every operation replaces, stays a few triples in the pending change, since each operation deletes the one before.
- Not changed, and other work: a compound does not tell the overlay which subjects its operations create (a paste does, with `created`), so the first later search that meets a restored subject reads it from HealthyData once: a `[restore n, restore 1]` makes about n calls of `triplesOfSubject`, as `main` does. Telling the overlay the subjects that a restore creates would take those calls away; it is a change of `operations.ts`, outside this issue. (Done in the review fixes.)

## Validation

- Targeted: `pnpm exec vitest run` of `operation-work`, `overlay`, `compound`, `operations`, `view-operations`, `connection-operations`, `image-operations`, `deletion`, and the property tests of the operations: all pass.
- The mutations above, each run against the two test files.
- `pnpm check`: passes (361 test files, 5,269 tests, 2 skipped; the script tests 24).
- Smoke on a fresh smoke stack with HealthyData `main` at `7befee5649575969492edeeb7a3d47a11d9b09bf`: `pnpm smoke:integration` 163 of 163 steps, which run compounds through the route; the GUI flows of `clipboard.spec.ts`, whose paste reads through an overlay, 5 of 5. The rest of the GUI suite was not run locally; CI runs it.
- `operation-cost.performance.ts` was not run: it times single operations, which this change does not alter.

## Known limitations and follow-up

- A search whose pattern many pending inserts match, such as the model of every restored resource, visits all of them: a later restore of one actor after a restore of n actors visits about 14 n pending triples, so that a compound of a restore of n and k later operations visits about 14 n k (corrected in the review fixes, which bound it; this said "linear in n"). Bounding it by the answer would need to know which altered subjects HealthyData does not hold.
- The HealthyData calls for the subjects that a compound creates (above; done in the review fixes).
