# Commit summary: the review fixes of one module for the measurements (#322)

Closes #322. It builds on `commit-summary-322-measure-scripts.md`. The review of pull request #630: seven findings (two P2, five P3); each was checked against the code and none was refuted.

## Findings and what changed

1. **No test held that a duration includes the reading of the body** (r-1). The body of an answer takes time of its own in the tests now, after its headers.
2. **A delete that failed threw away the results of the whole run** (r-2) of the restore, the exchange, and the validation measurements. They write their results before the delete of a model whose measurement is done; the restore after each of its two models. `mutations.json` holds how long the delete took, so it is written after it, as before #322.
3. **The defect of `record-web-fixtures.mjs` had no regression test** (r-3): a call without a body names no type of one.
4. **A refused operation did not say which one it was, nor why it was refused** (r-4). The error quotes what the app-api answered, at most 1,000 characters of it. `operate` takes a name for it, which the measurements of the edits, the formatting model, and the recorder of fixtures give.
5. **The first summary said more than holds of the global `fetch`, and left out two changes of the numbers** (r-5, r-6). Corrected there: the scripts on Trilibre's contract and on the fingerprint, and the GUI suite, call through it; the parsing of a JSON answer is in no duration; and the 95th percentile of the restore moves for some numbers of runs.
6. **`measure-reads.mjs` gave out a number of views that never got into its results** (r-7), as the durations of a concept's views have the same name. It is gone; the log says the number.

No Archi source was ported.

## Validation

- **The seven scripts that this round changes or whose answers it reads,** once on a fresh smoke stack with Trilibre at `337f3a1` (`origin/main`): `make-formatting-model.mjs`, `record-web-fixtures.mjs`, and the measurements of the exchange, the validation, the restore with the large model, the edits, and the reads. All ended with `0`. The result files have the same fields as those of the run before the review. `formatting.archimate` came out unchanged.
- Mutations, each failing at least one test: the clock stops at the headers, a call without a body names a type, and the name of an operation is not in its error.
- `pnpm check` with `CI=true`: green. 7,609 unit tests passed and 2 skipped, and 32 performance tests.
- Not run again: the measurements of the images, of the renamed keys, and of the storage, which this round does not touch but for the words of an error. The smoke suite and the GUI tests run in the pull request's CI.

## Known limitations and follow-up

- None beyond those of the first summary.
