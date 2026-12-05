# Commit summary: the lint rules' tests lint the given text also in CI (#320)

## Scope

The first CI run of pull request #375 (issue #320) after its second review failed in the job `checks`, on two tests of `scripts/lib/typecheck-scripts.test.mjs` that pass locally: the tests of the two lint rules for the scripts and the suites (a promise that nothing awaits; a comment that switches the type check off) found none of the lines they expect. This workset fixes the tests. The lint rules, the ESLint configuration, the workflow, and what `pnpm lint` checks do not change.

## Cause

Both tests lint a short text as if it were a file of the repository (`ESLint#lintText` with that file's path). With `CI=true`, which GitHub Actions sets, typescript-eslint infers a single run: it builds its program once from the files on disk and parses each file from that program, so the text the test gives is not what the rules see. They see the file on disk, which is clean, and report nothing. Locally `CI` is not set, the text is linted, and the tests pass. The failure is reproduced locally with `CI=true`: both tests fail the same way, and a plain `lintText` of the test's text reports no message at all, not even `no-unused-vars`.

`pnpm lint` lints the files on disk, so for it the single run is correct, also in CI: the rules did run on the real files there. Only a test of a given text is affected.

## Change

`scripts/lib/typecheck-scripts.test.mjs`:

- One helper, `reportedLines(rule, file, text)`, serves both tests in place of the two copies. It lints with `disallowAutomaticSingleRunInference: true` as an override for the scripts and the suites, so typescript-eslint parses the given text whatever `CI` says; its comment says why.
- A text that is not parsed (a fatal message) fails the test with that message, in place of an empty list of lines that reads like a rule that reports nothing.

## Validation

- `scripts/lib/typecheck-scripts.test.mjs`, 13 tests: passed with `CI=true` (failed before this change, as in CI) and without it; ESLint and the formatter pass on it.
- `pnpm check` after the change: green (318 test files, 4,510 tests passed, 2 skipped; 6 performance files, 20 tests). After it only this summary changed.
- `scripts/lib/architecture-rules.test.mjs`, the only other test that lints with ESLint's API, was checked for the same cause: it lints without type information (no program), passes with `CI=true`, and is not affected.
- The smoke suite was not run: nothing that it runs changed. No stack was started and no HealthyData commit is named for this workset; the first summary's run stands (HealthyData `main` at `f6071c6`).

## Known limitations and follow-up

None new. The follow-up of the earlier summaries is unchanged: [#377](https://github.com/SynArch-NL/WebArchi/issues/377), [#380](https://github.com/SynArch-NL/WebArchi/issues/380), and [#381](https://github.com/SynArch-NL/WebArchi/issues/381).
