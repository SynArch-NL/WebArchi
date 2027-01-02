# Commit summary: the second look at the menus and a new object that is not shown yet (#507)

## Scope

The fixes of the review changed behaviour, so they got a review of their own. It found no wrong behaviour, and left three findings about the tests and the documents, all handled here.

## Changes

- **Which container an edit counts for before it is handed over** was held by no test any more, as the hand-over sets it right (P2). `addedObjects.test.tsx` now asks the menu while an edit before it is not answered, for a note and for the Magic Connector's new element, which go through the two ways that an edit tells it.
- **An add to an element that has gone** (P2): `touchMenus.test.tsx` asks the menu while the add reads the relationships too, and not only once the object is stored. The summary of the first fixes said that each test fails without its part of the change, which was not so for this one.
- **ADR-0014** names one more case among its known limitations (P3): a drop that only connects what the view shows has Bring to Front offered until it is handed over.

## Archi

Nothing ported.

## Tests

Each of the three places that name a container was given a wrong one, and a test failed for each.

## Validation

- `pnpm check`, with `main` and the branch of #568 merged in: 10,074 tests passed (4 skipped), and the 32 of the performance suite.
- Not run here: the smoke suite and the GUI flows, which run in the pull request's CI. So no Trilibre commit was used.

## Known limitations

Those of ADR-0014.
