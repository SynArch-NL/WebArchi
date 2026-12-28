# Commit summary: the review fixes of the read and the operations smoke as modules (#322, #622)

Refs #322, closes #622. It builds on `commit-summary-322-read-and-operations-smoke.md`. The review of pull request #629, by angle: seven findings, all P3, two of them the same one; each was checked against the code and none was refuted.

## Findings and what changed

1. **The summary named a difference that is none, and left out one** (correctness-1): the step on the versions of a model is skipped when one of the three steps that read them failed. Corrected there.
2. **The summary said of four asserts that they only name a variable otherwise** (correctness-2, rules-2): two do. Corrected there.
3. **`scripts/healthydata-fingerprint.mjs` had not been run on its changed call** (rules-1). It was run on the preview, which it only reads: the script of `main` and that of this branch print the same fingerprint, 58,984 triples with the same hash. The summary names what had not been run.
4. **`docs/testing.md` said of every step of the read smoke that it takes its model's ID from `shared`** (rules-3). The demo model has a fixed ID, as the installation puts it there; it says so now.
5. **The tests of who calls saw a step's calls up to its first failed answer only** (rules-4). A test holds in the source that the read smoke names no client but the reader's and the scripts', and the operations smoke none but the editor's.
6. **Nothing held that the step on the versions compares all three groups** (rules-5). It asserts that the versions are as many as the folders, concepts, and views of the file: 339 of the demo model and 124 of the kitchen sink.

`AGENTS.md`, which this pull request changes for the new path of the read smoke, also names the second half of the lint rule on modal dialogs since #595, as #622 asks: a change of that file needs the owner's approval, so the two go together.

No Archi source was ported.

## Validation

- Mutations, each failing the new test: the operations smoke takes the admin's client out of the context, by its name and by `context.clients`.
- The number of objects was counted from the two files: 26 folders, 296 concepts, and 17 views, and 12, 97, and 15.
- `pnpm check` with `CI=true`: green. 7,599 unit tests passed and 2 skipped, and 32 performance tests.
- No stack was started for this round. The smoke suite runs in the pull request's CI, with Trilibre at `origin/main` (`337f3a1` as this is written), and with it the new assert.

## Known limitations and follow-up

- Part 4 of #322.
