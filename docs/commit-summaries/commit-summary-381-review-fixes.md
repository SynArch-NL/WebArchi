# Commit summary: the review fixes of the daily run that announces itself

Refs #381.

## Scope

The fixes for the agent's own review of the pull request of #381: seven findings after the refutation, all fixed. Besides them, the announcing job moves to a GitHub-hosted runner.

## Findings and what changed

1. **An issue that a person or a fix closed, opened again after a green run, was closed by the next green run.** A green run now renews the mark in every issue of the workflow that still says red, a closed one too, without a comment and without opening it (`scripts/lib/daily-run.mjs`). So an issue that is opened again after a green run is left to the person, whoever closed it. This goes further than the newest issue alone, since an older one can be opened again too.
2. **The title read as good news.** It is now "The daily run of CI on main failed and has to be green again".
3. **The review rule named no exception.** One sentence at the rule in `AGENTS.md`, "Code Review Rules", and the paragraph of `docs/testing.md` that repeats it: `announce-daily-run` is the one exception, and the guard holds it.
4. **A later run was known only when it wrote in an issue.** Every green run now renews the mark of the workflow's newest issue, so an older run that is started again finds the later one. It cannot while the workflow has no issue, or only ones that are left to a person; `docs/testing.md` says so. Whether a run opened an issue before is now read from its line in the text and no longer from the mark, as a green run leaves its mark in an issue that says nothing of it: started again and red, it opens an issue.
5. **One failed call lost the announcement.** When GitHub does not answer, or answers with 429 or a fault of its own, the whole announcement is repeated after 1, 5, and 15 minutes. Every try reads the issues first, so a request whose answer was lost gives no second issue and no second line, and an issue that was commented on gets no second comment when closing it failed. A call that GitHub refuses ends the job at once.
6. **The guard left the setup of the announcing job out.** `scripts/lib/ci-workflow.test.mjs` now compares the whole job: its steps, their inputs, its keys, its rights, and its runner.
7. **No test had two open issues of the workflow.** Added: a red run adds its line to the newest, and a green run closes both, each with its comment.

**The runner:** `runs-on: ubuntu-latest`, held by the guard. The one job with a right to write starts on a clean machine that no other job used. This replaces the first known limitation of `commit-summary-381-daily-run-announces.md`.

No Archi source is ported.

## Validation

- `pnpm check`: green (8878 unit tests, 2 skipped, and 32 performance tests; generators, typecheck, lint, format, documents, and architecture rules).
- 51 one-line changes of the script and the workflow each fail a test: the 27 of the first round, and 24 for the findings above and the runner.
- What the job uses on a GitHub-hosted runner, read-only: Git and the two actions of GitHub; the version of `.nvmrc` is among the versions that `actions/setup-node` downloads; at its pinned commit the action caches by itself for npm only, so not here. The code scan of this repository runs on such a runner already.
- Not verified before the merge: the job itself, as a scheduled run uses the workflow of `main` only.
- No stack test was run, so no Trilibre commit applies: no app, package, contract, fixture, or stack changes. The smoke suite runs in the pull request's CI. No smoke test, GUI test, or frozen drawing is affected, and the preview needs no update.

## Known limitations

- The job starts when every other job has ended. A run whose jobs still wait for a runner is announced only after that.
- A comment whose own answer was lost is written again by the next try, so it can stand there twice.
- An issue opened again before any green run is still the workflow's, and the next green run closes it.
