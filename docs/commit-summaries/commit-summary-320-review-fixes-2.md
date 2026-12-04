# Commit summary: the second review's fixes of CI checking main, guarding its skip rules, and auditing the dependencies (#320)

## Scope

The review of pull request #375 (issue #320), round 2, "Claude review": a review of the commit of the first round's fixes (`52b2372`), then a refutation of every finding. Eight candidates; five were refuted, and three hold, all P3. This workset handles the three: one is fixed in the guard's test, one is a correction of the pull request's description, and one stays, with its reason.

The workflow `.github/workflows/ci.yml` does not change in this workset, and neither does anything a run executes: the change is one test file and texts.

## The guard of the workflow

`scripts/lib/ci-workflow.test.mjs`:

- **`review2-1`: a setup step that was given a `name` was no longer a setup step for the guard.** The test told a step that sets up Node or pnpm by the key it has in the lists, and that key is a step's name before its action. So `- name: Set up pnpm` above the action failed the guard (in the audit's job as a step beside the audit's command, in `checks` and the smoke job as a foreign step before the installation), against the header's own statement that the setup is free to change.
  - A setup step is now told by the action it uses (`actions/setup-node`, `pnpm/action-setup`), whatever it is named, and it has its action as its key in every list. What the lists hold of it is therefore the same with and without a name: its `with:` (the version from `.nvmrc`, and the store's cache), that it has no `env:`, and its condition (the one of the job `changes`).
  - A step with a command is never a setup step, so a command cannot hide behind the action of a setup: such a step is a project step under its name, and fails the lists of the steps and of the keys. A step under one of the lock's two names stays a step of the lock, which the count of the lock's steps refuses outside its two places.
  - Two tests of exactly this, on steps written out in the test: a name on a setup step leaves it a setup step under its action; a step with a command behind a setup's action, another action with a similar name, and a setup's action under a name of the lock are not setup steps.
  - The header says that the names of the setup's steps are among what the test does not hold.

## The pull request's description

- **`review2-3`: the list of the workflow's lines that touch where it runs did not match the diff.** Compared again with the workflow's diff against `main`, and corrected in the description:
  - sixteen `uses:` lines are a commit pin, of five actions: thirteen changed from a tag to a commit, and three are new in the job `dependency-audit` (the checkout, the setup of Node, the setup of pnpm). It said "the five `uses:` lines";
  - the `runs-on` of the new job, the expression of the other jobs (as it said);
  - `AUDIT` in place of `CHECKS` in the environment of the judging step (as it said);
  - as an effect without a changed line: the job `checks`, with its two steps of the lock, now runs in the daily run too, so the daily run holds the repository's lock for the checks as well as for the smoke suite; and the new job runs without the lock and needs the package registry. The first was missing.
- The same counts were checked in the two earlier summaries and in `docs/testing.md`, "CI". None is wrong: the first summary says "the five actions are pinned", which is the number of actions, and names no number of lines; the first review's summary and `docs/testing.md` name no count. Nothing was changed there.

## Not fixed

- **`review2-2`: a cancelled daily run still starts the smoke suite, now during the whole of the job `checks`.** It stays. The condition of `integration-smoke` begins with `always()`, which is also true for a cancelled run. The expression is the one `main` has; what grew is the time in which a cancellation meets it, from the seconds of the job `changes` to the length of `checks`, since `checks` now runs in the daily run. The reasons to leave it: the form is `main`'s; a changed status function (`!cancelled()` in its place) cannot be run before the workflow itself runs, so what GitHub does with it would be assumed, in the one condition that decides whether the smoke suite runs at all; and the cost of leaving it is one smoke run of a daily run that was cancelled.

## Tests

The mutations of the first two items were applied to the workflow, one at a time, and the guard run for each.

- These pass, as intended: a name on the setup of pnpm in `checks`, in the smoke job, and in the audit's job (the last is the review's case, which failed before); a name on every setup step of the workflow, the one of the job `changes` with its condition included.
- These fail: a command (`pnpm lint || true`) behind the named setup of pnpm in `checks`; the lint step replaced by a step named `pnpm lint` that uses the setup's action; the audit's command replaced the same way; a setup's action under the wait step's name in the audit's job; an `env:` or an `if:` on a named setup step; `node-version` in place of `node-version-file` on a named setup of Node.
- The two new tests fail when the setup step is told by its key in the lists again, as before this workset.

## Validation

- `scripts/lib/ci-workflow.test.mjs`: 48 tests passed (46 before, and the two new ones); ESLint, the formatter, and the scripts' type check pass on it (71 of 122 files, 51 listed, as before).
- `pnpm check`, after the last change to the test: green (318 test files, 4,510 tests passed, 2 skipped; 6 performance files, 20 tests; the scripts' type check 71 of 122). After it only this summary changed, and the formatter and the check of the documents' paths pass on it.
- The smoke suite was not run: nothing that it runs changed (not the workflow, the runner, the suites, `scripts/stack.mjs`, the app-api, or the web), so no stack was started and no HealthyData commit is named for this workset; the first summary's run stands (HealthyData `main` at `f6071c6`).
- **Not verified, and not verifiable before the workflow runs:** as in the two earlier summaries, GitHub's own evaluation of the workflow.

## Known limitations and follow-up

- A daily run that is cancelled while `checks` runs still starts its smoke suite (`review2-2`, above): the cost of one run, known and left.
- A lock step is told by its name, so a rename of one of the two is an edit of the test, as on `main`; the review weighed this and left it (a refuted candidate).
- The follow-up of the earlier summaries is unchanged: [#377](https://github.com/SynArch-NL/WebArchi/issues/377) (the advisory that makes the daily run red), [#380](https://github.com/SynArch-NL/WebArchi/issues/380) (the 51 files that wait for their types), and [#381](https://github.com/SynArch-NL/WebArchi/issues/381) (who hears of a failed daily run, which waits for a decision).
