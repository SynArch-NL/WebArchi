# Commit summary: the review fixes of the relationships after edits (#609)

The own review of the pull request for #609. Thirteen findings stood after the check of each: six P2 and seven P3. All are settled here, most of them by taking out what went beyond the issue.

## Scope

The issue asks that a gesture goes by the relationships as the edits before it leave them. The first commit also decided what happens to an edit made after the gesture, while its question is open, and to a change in another tab. That is gone. What stays is the rule for the edits before the gesture, in a narrower form.

## What is taken out

Each of these is as it was before the first commit:

- **After an answer.** An answer to ARM's question or to the New Connection question is taken as given. The edit is not worked out again, ARM does not ask twice, and a relationship that is gone by then does not become a new one.
- **A move out of an element** waits for every edit and always reads the relationships anew (#604).
- **A change in another tab, or in another open view.** Whether the view is read for it is as in #603, and the known limitation is back in ADR-0014.
- **An Undo or a Redo** counts for every gesture, whichever edit it is expected to be of. ARM's question behind the Undo of a drag waits for that again.

The tests that the first commit had adjusted for these, in `views.test.tsx`, `editing.test.tsx`, and `nestedConnections.test.tsx`, are as they were.

## What changed in the rule

- **A new relationship counts only when both its ends are at hand:** the parent and a child, or the two ends of a connection. So ARM's question about a second child opens while the nesting of the first is under way.
- **One end is enough in three cases:** a relationship between the parent and a relationship that the view shows, which ARM connects too; a drop, which connects to whatever the view shows; and the menus of the Magic Connector and `⊕` at a junction, whose relationships all have one type (`typesGoBy` of `apps/web/src/views/connectionEdits.ts`).
- **A gesture waits for those edits alone,** and no longer for everything that the command stack has. A drag made after the delete does not hold up the question.
- **One function waits for all six gestures** (`relationshipsStored` of `apps/web/src/views/viewEdits.ts`), the drop included. ADR-0014 says so.

## Findings

1. A drop planned again gave the answer for one element to another (P2, correctness-1): a drop is planned once.
2. A turn in another tab during the wait gave a second connection (P3, correctness-2): the relationships and the view are read for another tab's change as before #609, and a second child does not wait for the first any more.
3. A drop with an answered question was lost when a read failed (P3, correctness-3): nothing is read after the answer.
4. A nesting that a refusal dropped held back the edits after it (P3, correctness-4): it ends at once.
5. A dropped connection took the selection of a new object (P3, correctness-5): `relationshipFor` looks for a drop right after its read.
6. The question about a second child waited for the first (P3, correctness-6): see the rule above.
7. An Undo that was of another edit than expected was not waited for (P2, tests-docs-1): every one counts.
8. No test held that the New Connection question comes again (P2, tests-docs-2): it does not come again.
9. No test held the read of the view after a change elsewhere (P2, tests-docs-3): that read is gone.
10. Three waits had no test (P2, tests-docs-4): a Delete from Model that waits in the view, a Redo, and a drop after a relationship made in another view have one now. The one of `runEdit` has none: no edit that goes through it changes a relationship between two elements that the view shows.
11. The documents claimed a test that a move out did not have (P2, tests-docs-5): the move out is not part of the claim any more.
12. ADR-0014 and the summary did not say what the code does (P3, tests-docs-7): the drop uses the one function, the wait is for those edits alone, and the sentence about the adjusted tests is gone with them.
13. Visible behaviour went beyond the issue (P3, tests-docs-8): it is taken out.

The first summary is corrected where it described what is gone, with a line that names this one.

## Tests

- `apps/web/test/relationshipsBefore.test.tsx` has 38 tests, from 35. New are the waits of finding 10, the second child, a drag after the delete, an Undo of another edit than expected, a junction's menu, and findings 1, 3, 4, and 5. The tests of what is gone are out.
- A second commit, of tests alone, puts the second child in the parent itself. In the first, the child landed in the one that was nested before it. The full check ran again after it.
- 24 one-line changes of the rule each fail at least one test, among them: a gesture waits for every edit or for none; one end is always enough, or never for ARM, a drop, or a junction; an Undo, or an edit that waits in the view, does not count; and a drag marks the relationships as changed.

## Validation

- `pnpm check`: green on the final code. Unit suites: 440 files, 7,928 tests passed and 2 skipped; performance suite: 7 files, 32 tests.
- On a fresh smoke stack with Trilibre `main` at `337f3a1`: `pnpm smoke:integration`, 174 of 174 steps, and the GUI specs `arm`, `connections`, `quick-edits`, `diagram-editing`, and `touch-shell-connect`, 40 passed. The flows of `quick-edits` with ARM's question pass unchanged.
- Not run: the rest of the GUI suite, which the pull request's CI runs, and the comparison with Archi's images, as nothing is drawn in another way.

## Archi

Nothing ported.

## Known limitations and follow-up

- A relationship that was turned, reconnected, or deleted in another tab or another open view does not make this view read itself (ADR-0014, the bullet of #603). A nesting right after a turn in another open view now waits for that turn and goes by the new direction. Until this view has read itself, it can add a second connection.
- The menus of the Magic Connector and of `⊕` do not wait for an edit that still waits in the view.
- The waits have no time limit of their own (#574).
