# Commit summary: the review of the lint in parts (#671)

Refs #671. The agent's own review of pull request #687 had seven findings: two P2 and five P3. Six are fixed here, and one is an issue of its own.

## Fixed

- **The test that every file is linted once** has 30 s instead of 5 s. It asks ESLint of some 1,250 files, five times each, which takes 1.6 s alone and passed 5 s on a loaded machine.
- **`scripts/lint.mjs` has tests of its own,** which start it with a stand-in for ESLint: every part runs with its folders and with the options that were given; the lint fails when any part does, after all parts ran; and it says which part was killed. Before, the lint could stop failing without a test that noticed.
- **A part that a signal ended,** as when the machine's memory runs out, left no word. The script now names the part and the signal.
- **An option about the whole run,** such as a report in a file or `--max-warnings`, does not work in parts. The header of the script and `docs/testing.md` say that it needs `pnpm exec eslint .`. Nothing in the repository uses one.
- **The comment on typescript-eslint's single run** gave a reason that does not hold. It says what the path is for.
- **The old lint's memory** had another number in the first commit summary and in the test than in the table and in `docs/testing.md`.

## Not fixed here

- **`AGENTS.md` names `pnpm exec eslint . --prune-suppressions`.** It works, in one process and without the new room. A change to that file needs the code owner's approval, so the line is issue #688, to go along with the next change there.

## Archi

Nothing ported.

## Tests

Each of these mutations of `scripts/lint.mjs` fails one to six of the new tests: the exit code of a part lost; the options not passed; the arguments of the parts not passed; the parts after a failing one left out; and nothing said of a part that was killed.

## Validation

- `pnpm check`: 9,822 tests passed (4 skipped), and the 32 of the performance suite.
- The smoke suite and the GUI suite were not run: only a script of the checks, its test, and a document change. No stack ran, so no Trilibre commit was used.

## Known limitations

- Those of the first commit summary.
