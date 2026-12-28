# Commit summary: a gesture goes by the relationships as the edits before it leave them (#609)

Closes #609. It stands on the pull requests of #571 and #573, which change the same files.

What this commit did beyond the issue is taken out by `commit-summary-609-relationships-after-edits-review-fixes.md`. The statements about it below are corrected.

## Scope

ARM went by relationships that were read up to a minute before. A nesting right after a delete of the relationship between the two asked for a connection of a relationship that was gone, and the app-api refused the whole nesting.

A nesting, a new element in an element, a drop from the model tree, a connection drawn, the Magic Connector, and the touch shell's `⊕` now go by the relationships as they are once the edits before them are stored. ARM's question still opens at once when nothing before it changes a relationship of the two.

## Main changes

- `packages/editing/src/changes-relationships.ts` (new) says which operations change a relationship, and between which concepts, and `apps/web/src/editing/relationshipEdits.ts` (new) which edits that can do so are under way.
- One function waits for those edits for every gesture (`relationshipsStored` of `apps/web/src/views/viewEdits.ts`), and what they changed is read anew, although the other reads wait.
- A connection drawn also waits for the edits that still wait in the view (`PlaceInOrder.earlier`). The touch shell shares the question that follows (`relationshipFor` of `connectionEdits.ts`).
- The bullet of issue #603 in ADR-0014 has the rule with the alternatives.

A new element has no relationship itself, so its tests change the one from its container to a connection there.

## Tests

- `apps/web/test/relationshipsBefore.test.tsx` (new) has each gesture with the relationship deleted, made, and turned round just before, over a view as stored that refuses a connection of one that is gone. `touchConnectDropped.test.tsx` has `⊕`.
- The one-line changes of the rule that fail a test are in the summary of the review fixes.

## Validation

- `pnpm check`: green. Unit suites: 440 files, 7,920 tests passed and 2 skipped; performance suite: 7 files, 32 tests.
- On a fresh smoke stack with Trilibre `main` at `337f3a1`: `pnpm smoke:integration`, 174 of 174 steps, and the GUI specs `arm`, `connections`, `quick-edits`, `diagram-editing`, and `touch-shell-connect`, 40 passed. The flows of `quick-edits` with ARM's question pass unchanged.
- Not run: the rest of the GUI suite, which CI runs, and the comparison with Archi's images, as nothing is drawn in another way.

## Archi

No Archi code was ported. In Archi each command changes the model before the next gesture starts.

## Known limitations and follow-up

- The menus of the Magic Connector and of `⊕` do not wait for an edit that still waits in the view. They offer types, which only the relationships of a junction limit; the app-api refuses one that does not hold.
- The waits have no time limit of their own (#574).
