# Commit summary: the second review of the rule tests (#325)

## Scope

The agent's second review of pull request #378, of the commit of the first review's fixes (`0e0d21b`), which changed how the mutant script runs and judges the tests of a mutant. A light, focused review: one reviewer read that commit, ran the script with interrupts and with real outcomes of the test runner, and tried to refute its own candidates.

## Outcome

One finding, low; five candidates refuted:

- The kill of a process group could reach a process outside the run: refuted by interrupts with `SIGINT`, `SIGTERM`, and `SIGHUP` to the script and `SIGINT` to its group, at the baseline, early, and during a mutant: every time exit 130, the running mutant reported `interrupted`, no next mutant, and no test process or temporary folder left.
- The judgement could count a broken run as killed: refuted over a syntax error, a throw at import, a failing `beforeAll`, a folder without tests, a failing global setup, and a timeout: each is an `error`.
- The links per dependency could resolve a workspace package to the working tree, or write into it: refuted; a mutant of `packages/core` tested from the app-api is killed in the copy, and a run writes nothing into the working tree.
- A new rule test might not fail under its mutant, and the documents might say what the code does not do: refuted.

**The finding (P3):** on Windows a negative process ID reaches no process, so an interrupt would not end the running tests and the time limit would end nothing; the error was swallowed. **Changed:** `scripts/mutants.mjs` refuses to run on Windows with a message (exit 2; `--list` still answers), and `docs/testing.md` says so. Not run on Windows.

No code of the product changed. No Archi source is involved.

## Validation

- `node scripts/mutants.mjs --list`, Prettier, and ESLint on the changed files: passed.
- `pnpm check`: passed (see the pull request's description for the numbers of the run on this commit).
- Not run again: `pnpm mutants`, which killed all 47 mutants on `0e0d21b`; this commit adds a refusal before the run starts. No smoke run: nothing it runs changed.

## Known limitations and follow-up

- As in the summaries before: #386 (the undo refused in a model that breaks a rule) and #387 (the operation types that the property test does not draw).
