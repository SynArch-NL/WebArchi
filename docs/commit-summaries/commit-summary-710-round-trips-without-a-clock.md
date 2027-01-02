# Commit summary: the count of round trips in the app-api's tests does not depend on the clock (#710)

Closes #710.

## Scope

"checks the depth of many objects that move a level deeper together (#360)" in `apps/app-api/test/reads-at-once.test.ts` failed on a loaded machine: it counted 17 round trips in place of 25. The fault is in how the test counts. What the app-api reads has not changed.

## The cause

The tests of that file count the calls to Trilibre of one request, and the round trips that these take. A call took 200 ms, and a round trip began where more than 100 ms lay between the starts of two calls. On a loaded machine the calls do not start when they could, so two round trips can lie closer together than that, and the calls of one further apart.

## Changes

- `apps/app-api/test/reads-at-once.test.ts`: Trilibre in memory holds the calls until the app starts no more of them, and then answers them together. That is one round trip. So a call that waits for the answer to another one counts in the next round trip, however long the machine takes. That the app starts no more calls shows from 50 turns of the event loop without one, and not from a time.
- The expected counts stayed as they were.

No code of the application changed.

## Comparable places

The other tests of the app-api that give a call to Trilibre a time use it to have calls overlap. They count the calls that are open at once, and no round trips.

## Archi

Nothing ported.

## Validation

- **On a loaded machine:** the file passed 6 times of 6, side by side with each other and with other test runs. Its tests take about 5 s in place of 24 s there.
- **It still tells reads that wait for each other:** in three trials the app made reads one after the other that it makes at once: those of a view, those of the objects that move, and the chain of a destination before the places in it. Each time the tests that name them failed.
- `pnpm check`: 10,039 tests passed (4 skipped), and the 32 of the performance suite.
- Not run: the smoke suite and the GUI flows, which this does not touch. The pull request's CI runs them. No stack was used, so no Trilibre commit is named.

## Known limitations

None.
