# Commit summary: the review fixes of the reads that ask HealthyData at once (#248)

## Scope

The fixes for the agent's own review of pull request #259 (issue #248). It was a full review at high effort, and a second pass tried to refute each finding. Six findings survived. Four are fixed. Two stay as known limitations. Four were refuted (below).

## Findings and changes

- **A failed read can now come before a refusal** (the commit summary of #248). The class of the element that a destination shows is read for every destination before the checks. A read of HealthyData that fails is therefore reported before a refusal of an earlier move, which is no longer true of only two failed reads, as the summary said. The summary now says so. The behaviour stays: such a read fails only when HealthyData does.
- **The references of a level asked for the read's permits before the next level's search** (`apps/app-api/src/models/reader.ts`). Both share the read's 12 permits, and a level that refers to more than about 2,400 new concepts would have made the descent wait. The loop now asks for the next level's search first, then for the references of the level it has. The calls and round trips stay as they were (`reads-at-once.test.ts`).
- **Two tests of the operation's type, and a fallback that could not run** (`apps/app-api/src/models/operations.ts`). `readDestinations` now reads what a move needs of its destinations. Another edit gives it no moves, so it reads nothing for them and needs no fallback.
- **The comment of the read smoke's view bound** (`tests/integration/read-smoke.mjs`) now adds up to its formula: three, one per further level, and one per level for its references, so 4 + 4 × depth.
- **The destinations' reads go on after a conflict or a missing object,** and **the references already asked for go on when a view's descent fails.** These stay as known limitations below: such reads end soon, read only, and come only with an edit or a read that fails.

Refuted, not fixed:

- **A move into many destinations starts many reads at once.** The snapshots, three calls per object, and the objects' own chains already started all at once. Only distinct destinations are added, and a move has at most as many as it has objects.
- **The round trips of the new test may split on a loaded runner.** The calls of one round trip start when timers set in one turn fire, and those fire in one turn of the event loop, so a stall delays them together.
- **`sharedReads` could serve the other callers of `ancestry`.** That is beyond F4, the move into another container.
- **`referenceSearches` in `reader.test.ts` copies the reader.** It derives the bound from the stored triples, and no level of Archisurance's views refers to more than 200 resources, where a search would split.

No Archi source is involved.

## Validation

- `pnpm check` passed: 3256 unit tests, with 1 skipped, and the performance tests.
- The smoke suite was not run again for this commit. The change keeps the calls and round trips, which the unit tests check, and the first commit's stack runs stand, HealthyData at `origin/main` `f6071c6`. CI runs the full smoke suite on the pull request.

## Known limitations

- A move whose snapshots conflict, or name an object that is not stored, still reads its destinations to the end after it has answered.
- A view whose descent fails still reads the references it asked for after it has answered.
