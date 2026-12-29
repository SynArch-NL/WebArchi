# Commit summary: the tests of the model tree wait for what they expect (#646)

The findings of the agent's own review of pull request #647: one P2 and two P3. All hold and all are fixed.

- **The selection moves later than the rows** (P2): the tree takes each folder's answer by itself, and moves its selection once all are in. The test waited for the rows only. It waits for both now.
- **Four other tests of the file had the same weakness** (P3): three expect the notes of a failed read to be gone, and the one of a closed folder expects such a note. None was seen to fail. They wait for what they expect too, and issue #646 names them.
- **`waitFor` does come round while a test holds the clock** (P3): its polling stops then, but it also looks at each change of the document. So `rowGone` of the first commit is gone, and the six places use `waitFor`, as [the testing guide](../testing.md) asks. The first commit summary says otherwise in its second paragraph.

No code of the application changed.

## Validation

- The file passes: 22 tests. It passes too when the tree is made to draw every answer eight tasks late, and when only the root's answer is late, for which the review saw the first commit fail.
- With the tree made to keep the rows of a folder that is gone, the test of #580 fails as before.
- Type check, lint, and format of the changed file. The full check ran on the first commit; this one changes the same test file only.

## Known limitations

None.
