# Commit summary: the review fixes of CI checking main, guarding its skip rules, and auditing the dependencies (#320)

## Scope

The review of pull request #375 (issue #320), round 1, "Claude review": three reviewers (correctness; security and tests; documents and rules), then a refutation of every finding. Twenty-two candidates; six were refuted, and sixteen hold: four P2 and twelve P3. This workset handles all sixteen: fifteen are fixed, and one stays, with its reason (`security-tests-7`, below).

The earlier summary, `commit-summary-320-ci-main-checked-skip-guarded.md`, is corrected where the review found it factually wrong or against the rules of the repository; it names those corrections in a section of its own at its end.

## The workflow

`.github/workflows/ci.yml`, two changes:

- **`correctness-2`: the daily smoke run waited for green checks.** The condition of `integration-smoke` is `always() && (github.event_name == 'schedule' || needs.checks.result == 'success') && github.event.pull_request.draft != true` again, as on `main` before this pull request: in the daily run the smoke suite runs whatever `checks` concluded, since it answers another question (whether the newest HealthyData `main` still works with WebArchi), and a failed check of that day must not hide the answer. `CI result` needs both, so it is red when either fails; the test of its judgement has the cases (failed checks with a green, a failed, and a skipped smoke suite), and the list of conditions holds the expression. A pull request and a run by hand run the smoke suite after green checks, as before.
- **`docs-rules-7`: the header said that a run by hand checks `main`.** It says that the daily run checks `main` as merged, and that a run by hand runs the same jobs on the branch it is started on.

## The guard of the workflow

`scripts/lib/ci-workflow.test.mjs`:

- **`refute-1`: the test held the steps of the lock word for word, and the order of the setup.** How the lock is taken and released, and how Node and pnpm are set up, belong to where the workflow runs, and must be changeable without an edit of this test. The two steps of the lock are now left out of every list by their two names (the steps, the conditions, the forgiven lines, the keys). What `main` already asserted of them stays: the two names, one wait step per job that runs `scripts/stack-lock.sh --ci` and may not fail, the wait before the load of the job, and the release after the build or after the stack is down. New is a count: the two jobs have each of the two steps once, and no other job has one, so that a project step cannot take one of the names and leave the lists. Of the setup the test holds that the checkout is first, that the installation precedes the commands, and that nothing but the two setup actions stands between them in `checks`; not which setup steps there are, how many, or in which order.
- **`security-tests-1` (P2): what hands the answers on was not held.** The two scripts are run by the test with an environment of its own, so the workflow's own wiring could be a constant. Held now, with their expressions: the output `code` of the job `changes` (and that no other job has outputs, and no other step the classifier's id), the `env` of the step that classifies the changed files, and the `env` of the step that judges the jobs.
- **`security-tests-2` (P2): a step was held by its name, and a job by `if` and `needs` only.**
  - The steps of `checks` behind the installation are compared as whole steps with the commands of `pnpm check` and the build: each is `run: <command>` and nothing else, so a step that only carries a command's name, or a command with a key beside it, fails. The installation and the audit's command are compared the same way.
  - The keys are an allow-list: the workflow has `name`, `on`, `jobs`; a job `name`, `if`, `needs`, `outputs`, `steps`; a project step `name`, `id`, `if`, `run`, `uses`, `with`, `env`, and is a command or an action, never both. That refuses `shell`, `defaults`, `working-directory`, `strategy`, `timeout-minutes`, `container`, and `continue-on-error`.
  - Every `with:` of a project step is listed with its values, so no checkout of the repository can name a `ref` of its own and the checkout of HealthyData names `main`; the setup steps may only read `.nvmrc` and add the store's cache. Every step with an `env:` is listed, and the `env` of the step that collects the logs is held.
- **What the test deliberately does not hold**, said in its header with the reason: `runs-on`, `permissions`, `concurrency`, and an `env` of the workflow or of a job (left out of the keys by name and not read); the steps of the lock beyond the above; the setup's steps; and the secrets (the `env` of the step that validates them, the `with` of the step that makes the token, the `token` of the checkout of HealthyData). A line of those kinds can weaken a run without a failing test; it is reviewed as a change of the workflow.

## The other tests, and one lint rule

- **`security-tests-3`: the test of "no report" used a shape that pnpm does not give.** `scripts/lib/dependency-audit.test.mjs` runs the script with a stand-in that prints nothing as a report and the registry's error on its error output, as pnpm does, and with one that prints nothing at all: both end with 1 and "gave no report".
- **`security-tests-4`: `// @ts-nocheck` made a file count as type-checked.** `eslint.config.mjs`: `@typescript-eslint/ban-ts-comment` in the block of the scripts and the suites refuses `@ts-nocheck` and `@ts-ignore`, and asks `@ts-expect-error` for its reason, as the TypeScript sources have it. `scripts/lib/typecheck-scripts.test.mjs` lints a text with the four comments as a file of each folder and as a file that waits.
- **`security-tests-6`: an option added to the configuration, or a script with another extension, escaped the check.** The test compares all compiler options of `tsconfig.scripts.json` and its keys, and that the base is strict; and it asserts that the files of the two folders are `.mjs` files, beside the lock script and the list. The third part of the finding (a file swapped on the list under the same count) was refuted: the list is a reviewed file.
- **`security-tests-9`: a step that throws something that is no `Error` had no test.** `scripts/lib/smoke-runner.test.mjs`: a thrown text, a rejection without a reason, and a thrown `null` are recorded as failed with their text, and the runner goes on to the next step.

## The documents

- **`correctness-1` (P2) and `docs-rules-1` (P2): follow-up work without an issue.** The advisory against the web's sanitiser library that makes the daily run red is [#377](https://github.com/SynArch-NL/WebArchi/issues/377); the 51 files that wait for their types are [#380](https://github.com/SynArch-NL/WebArchi/issues/380). Both are linked from the first summary's limitations; #380 also from `docs/testing.md`, "Types of the scripts and the suites", and from the row of the index. No dependency is updated here.
- **`docs-rules-4`: three facts of the first summary were off** (the counts of the files that pass, the lockfile's change, the test files with fallbacks). Corrected there.
- **`docs-rules-5`: the reason for the daily run rested on the number of runners and of merges a day.** `docs/testing.md`, "CI", and the first summary give the project's reason: a run per merge repeats what the pull request's own run did minutes earlier (it checks out the merge with `main`), each such run takes the repository's lock, and runs on `main` share a concurrency group in which a newer run cancels the one before it.
- **`docs-rules-6`: "an audit that gave no report" fails the job** only for the production dependencies; `docs/testing.md` says so, and that one of the development dependencies is a warning.
- **`docs-rules-8`: the row of the index did not say who decided.** `docs/adr/README.md`: the row names the outcomes as the agent's choices within the issue, approved with its pull request, and stands directly after "When CI runs on a pull request". It also says what the test leaves to where the workflow runs.
- `docs/testing.md`, "CI", and `docs/development-agreements.md` follow the changes above: when the smoke suite runs, what the guard lists and what it leaves out, and the lint rule.

## Not fixed

- **`security-tests-7`: nothing holds the workflow's `permissions` or what the token for HealthyData may do.** It stays. What a run and its token may do is decided where the workflow runs, with the runner and the secrets, and a project test that pins it would have to be edited for every change there (the same reason as `refute-1`). The test's header names it among what it does not hold. The half of the finding on the pins was refuted: a test without the network cannot know that a commit is the release's.

## Tests

Each of these fails with the mutation named (all tried); the mutations of the workflow were applied to the file one at a time and the guard run for each.

- The wiring: a constant for the job's output `code`, or the output read from a step that does not exist; a constant for `RESULTS`, `CODE`, `DRAFT`, `EVENT`, `CHANGES`, or `AUDIT` of the judging step; a constant `EVENT_NAME`, or `github.head_ref` as `BASE_REF`, of the classifying step.
- The steps: `- name: pnpm lint` with `run: "true"`, and the same for the installation and the audit; the lint step removed, with `|| true`, with an `if:`, with `continue-on-error`.
- The keys: `shell` on a step; `defaults` on a job and on the workflow; `working-directory` on `pnpm test`; `strategy`, `timeout-minutes`, and `container` on a job; `timeout-minutes` on a step.
- `with:` and `env:`: `ref: main` on the checkout of `checks` and on that of the audit; another `ref` on the checkout of HealthyData; `node-version` in place of `node-version-file`; an `env:` on the smoke suite's step and on a setup step.
- The daily smoke run: the condition without its `schedule` alternative.
- The lock: the lint step renamed to the release step; a third step under the wait step's name with `pnpm test || true`; a lock step in the audit's job; `continue-on-error` on the wait step; the wait step moved behind the build.
- These pass, as intended, since they are not the project's to hold: the release step's command reworded; its condition changed; an `env` on the wait step; the wait step moved before the installation; one setup step of Node instead of two; `permissions: write-all`; another `runs-on`; an `env` on a job.
- `dependency-audit.test.mjs`: an empty report read as a clean one in `scripts/audit-dependencies.mjs`.
- `typecheck-scripts.test.mjs`: `noImplicitAny: false` and `strictNullChecks: false` added to `tsconfig.scripts.json`; a file `scripts/lib/x.js`; `ts-nocheck` allowed by the lint rule.
- `smoke-runner.test.mjs`: `error.message` in place of the text of what was thrown.

## Validation

- The four changed test files: 94 tests passed (`ci-workflow.test.mjs` 46, `dependency-audit.test.mjs` 18, `smoke-runner.test.mjs` 17, `typecheck-scripts.test.mjs` 13); ESLint and the scripts' type check pass on them (71 of 122 files, 51 listed, as before).
- `pnpm check`, after the last change: green. The generator check, the type check of the workspaces and of the scripts, lint, formatting, the documents, the architecture rules, 318 test files with 4,508 tests passed and 2 skipped, and the 6 performance files with 20 tests.
- The smoke suite was not run: neither the runner, the suites, `scripts/stack.mjs`, the app-api, nor the web changed (the runner got a test only), so no stack was started and no HealthyData commit is named for this workset; the first summary's run stands (HealthyData `main` at `f6071c6`).
- **Not verified, and not verifiable before the workflow runs:** that GitHub evaluates the changed condition of `integration-smoke` as the test's list reads it (the expression is the one `main` had); the first daily run shows it.

## Known limitations and follow-up

- The daily run and a run by hand are red until the advisory of [#377](https://github.com/SynArch-NL/WebArchi/issues/377) is fixed.
- 51 files wait for their types: [#380](https://github.com/SynArch-NL/WebArchi/issues/380).
- A failed daily run reaches nobody by itself: [#381](https://github.com/SynArch-NL/WebArchi/issues/381), which waits for a decision.
- On a day that `checks` fails, the daily run costs a smoke run under the repository's lock that it did not cost in the first form of this pull request; that is the price of the answer on HealthyData's `main`.
- The guard does not hold the environment's lines of the workflow (above); a change of those is seen in the review of the workflow only.
