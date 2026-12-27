# Commit summary: the review fixes of the editor's images, specializations, and property lists (#315)

## Scope

The agent's review of pull request #617 at `1fd925e1`, which moves the operations on images, on specializations, and on the properties of several objects to parts of the editor (`commit-summary-315-editor-images-and-profiles.md`, after the guard tests of `commit-summary-315-image-profile-property-guards.md`). Six candidates, none refuted. None is about the code that moved, and no code changes: tests and documents do.

## The findings

- **No test held who made the change, and when, for any of the seven operations that move** (P2). Each builder writes the last change of the model itself, and the move touched that line in all of them. Two tests hold it now, by the triples that are stored:
  - `apps/app-api/test/image-profile-property-edits.test.ts`, for each of its 18 edits and its inverse: the signed-in user, the time of the request, and the type of the operation, each once;
  - `apps/app-api/test/round-trip.test.ts`, which runs one table with an operation of every type of the contract, for each of them. So it also holds the operations of step 1 and those that the open steps of #315 move.
  - The round trip asks too that each of its operations changes something. One did not: the sort met properties that the move before it had put in order. The two changed places.
- **No test held what the undo of an edit of a specialization still asks** (P2). Three undos that no longer fit are refused with their words, and fit again once the edit that came between is undone: of a delete that is undone already, of a delete whose place a new specialization has, and of another concept type while a concept of that type has the specialization.
  - The same gap was there for the texts that a model file cannot hold: the path of an image, the name of a specialization, and its features were asked of a new edit only. They are asked of a restore now too.
- **No test held that a specialization in use may be given the concept type that it has** (P3). The edit that sets what the specialization has names its type too.
- **The test "asks only for the model when no key changes" compared two numbers of calls** (P3), so a call more in both passed. It holds what each edit asks: the model, and for a key that none has one search for it.
- **A statement in the summary of the guard tests was wrong** (P3): of the 12 mutations that are left, two do change what a search asks of Trilibre, though no answer. The summary is corrected, and says which two.
- **The summary of the move counted five casts and named four** (P3). It names the fifth, of the new specialization.

`docs/testing.md` says what the two tests hold now.

## Archi

Nothing ported.

## Validation

- **Mutations,** 64 one-line changes in a copy of the tree, each against one of the two test files, all noticed:
  - another actor, and another time, in each of the seven builders that moved, against the guard tests;
  - the same in each of the 20 places where the app-api writes the last change of an edit, against the round trip;
  - the changes that the review made for its other findings, a restore that skips the check of a text, and a value of the last change before that stays.
- `pnpm mutants` for the nine new mutants: 9 killed.
- `pnpm check`: passed, with 7,441 unit tests (2 skipped) and the 32 timed tests.
- Not run: the smoke suite, as no code of the app changes; it runs in the pull request's CI.

## Known limitations and follow-up

- The three steps that are left, in #315.
