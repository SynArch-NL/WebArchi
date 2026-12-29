# Commit summary: the test of a tree folder that is gone waits for its rows (#646)

A test of the model tree failed twice in full runs of the checks while the code was right: "takes the rows of a folder away that is gone, and selects the folder in their place" in `apps/web/test/answeredAgain.test.tsx`. It looked at the rows right after the reads had ended, but the tree may draw what it read some tasks later, on a busy machine.

## What changed

- `rowGone` in that file waits until the tree has taken the row away, for at most fifty rounds of the reads, and then expects it to be gone. It goes by the state, not by the clock, and also works while a test holds the clock of the repeated reads, in which `waitFor` does not come round.
- The two tests of the file that expect a row to go after one event use it. The one of a closed folder does not wait for the tree: it closes the folder itself.

No code of the application changed.

## Validation

- With the tree made to keep the rows of a folder that is gone, the test fails as before.
- The file passes three times in a row.
- `pnpm check` passes: 8,371 unit and component tests (2 skipped) and the 32 of the performance suite.
- Not run: the smoke suite and the GUI flows, which this test does not touch; CI runs them. No stack was used, so no Trilibre commit is named.

## Known limitations

None.
