# Commit summary: a red daily run of CI opens an issue, and the next green one closes it

Closes #381.

## Scope

The daily run is the only run that checks `main` as merged, meets the newest `main` of Trilibre, and audits the dependencies, and nothing announced it when it failed. The owner decided on 2026-12-29 that the workflow opens an issue when the daily run is red and closes it at the next green one. What the daily run checks is unchanged, and no other run is announced.

## Changes

- **`.github/workflows/ci.yml`:** a last job, `announce-daily-run`, on `schedule` alone and after every other job, `CI result` included, whatever they concluded. It has the one right to write in the workflow, `issues: write`; the workflow itself keeps `contents: read`. It checks the repository out without submodules, history, or a stored token, sets up Node, and runs one script; it installs nothing. The results of the jobs and the token reach the script by `env:`.
- **`scripts/announce-daily-run.mjs`,** with its rules in `scripts/lib/daily-run.mjs`:
  - a red run, a cancelled one included, opens an issue when none is open and otherwise adds its line to the open one; a green run closes it with a comment that links the run;
  - a run that somebody starts again opens no second issue, and changes nothing when a later run has ended since;
  - only an issue that the workflow's own account wrote and that holds the script's mark is changed or closed. An issue that a person closed stays closed, and one that a person opened again after a green run is left to them;
  - it writes the names that the workflow gives its jobs, with their results, the commit, and the address of the run, and nothing that a job put out;
  - a call that GitHub refuses fails the job, with an annotation.
- **`scripts/lib/ci-workflow.test.mjs`:** the job, its steps, its condition, its `with:` and `env:` in the guard's lists; `CI result` needs every job but this one, and this one needs all of them; and no job but this one, nor the workflow, has a right to write.
- **`scripts/lib/daily-run.test.mjs`** (new): the rules above against a stand-in for GitHub, and the script run as a command against the same stand-in behind HTTP.
- **Documents:** the job in `docs/testing.md`, "CI", and `docs/development-agreements.md`, §10 and §11; the owner's decision as a row in `docs/adr/README.md`.

No Archi source is ported.

## Validation

- `pnpm check`: green (8866 unit tests, 2 skipped, and 32 performance tests; generators, typecheck, lint, format, documents, and architecture rules).
- 27 one-line changes of the script and the workflow (the author not checked, a closed or reopened issue taken, a second issue for the same run, a job's output written, the condition, the rights, the needs, a constant in place of the results) each fail a test.
- The issue list of GitHub was asked, read-only, for the issues of a bot account by the filter that the script uses, in this repository and in a public one: it takes the account's name with its brackets and answers with that name as the author.
- Not verified before the merge: the job itself, as a scheduled run uses the workflow of `main` only. The first daily run after the merge shows a green "Announce the daily run" that says "The run is green, and no issue of a red one is open."; the first red one after that shows whether the token may open the issue.
- No stack test was run, so no Trilibre commit applies: no app, package, contract, fixture, or stack changes. No smoke test, GUI test, or frozen drawing is affected, and the preview needs no update.

## Known limitations

- The job runs on the runner of the other jobs, so a day without that runner is not announced.
- An issue closes at the next green run, also when a test fails only now and then; the text of the issue asks for an issue of its own for such a cause.
- GitHub mails a new issue to the accounts that watch the repository's issues; the issue names and assigns nobody.
