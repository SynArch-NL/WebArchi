# Commit summary: CI checks main daily as merged, guards its own skip rules, and audits the dependencies (#320)

## Scope

Issue #320, a medium finding of the quality review 2026-12 (#333), with six items: `main` was never checked as merged; the workflow's skip rule had no test of the script that decides it and nothing guarded the inside of the jobs; no dependency check ran and the actions were pinned by a tag; `generate:check` repeated the list of the generators; seven shell scripts were copies of HealthyData's with manual diff commands as their only check; and the `.mjs` files under `scripts/` and `tests/integration/` were outside the type checker, with a smoke runner whose `assert` took any truthy value and whose skipped steps counted as passed.

The branch is `ci/320-main-checked-skip-guarded` from `main` at `71a7082`. Not included: the choice of an update bot (#92), and no dependency is updated here.

## Changes

### 1. `main` is checked as merged, in the daily run

- `.github/workflows/ci.yml`: the job `checks` no longer leaves the daily run out (`if: needs.changes.outputs.code == 'true'`), and `integration-smoke` runs after green checks on every event. `CI result` loses the skip that it allowed the daily run.
- **Chosen:** the daily run. It costs the time of `checks` once a day and finds a `main` that two green pull requests broke together at most a day later; the next pull request's run meets the break too, as it checks out its merge with `main`.
- **Not chosen:** a run on every push to `main`. It repeats what the pull request's own run did minutes earlier, each such run takes the repository's lock, and the runs of one branch share a concurrency group in which a newer run cancels the older: merges close together would cancel each other's runs, and one at the hour of the daily run would cancel that. Changing that group is not part of this issue.
- A pull request's run is as before: when it is opened, reopened, or marked ready, not on a push (#154).

### 2. The guard of the skip rules

`scripts/lib/ci-workflow.test.mjs`:

- runs the script of the job `changes` that decides "documentation only", with bash as GitHub runs a step, against temporary repositories with an `origin/main`: documents only; Markdown in the root; a `main` that moved on with code (the merge that a pull request's run checks out); a source file, a new file in the root, Markdown elsewhere, the workflow, a folder whose name starts with `docs`; one code file among documents; a file moved into `docs/` (code, by its old path) and a removed file; no changed file, another base, and other events (code); and a range that cannot be read (the step fails and writes no output);
- lists the steps of every job in their order. The steps of `checks` are the installation, the lock, the commands of `pnpm check` read from `package.json`, the build, and the release of the lock, so the two lists are held equal by the test; the named steps of `integration-smoke` are held with their commands;
- lists every `if:` of a job or a step with its expression, and every line of a step that lets a command fail (`|| true` and its kin), and asserts that nothing has `continue-on-error`;
- runs the judgement of `CI result` for the new cases: the daily run and a run by hand need every job, a pull request is allowed the one skip of the audit and no other.

### 3. The dependencies and the actions

- A new job `dependency-audit` ("Audit of the dependencies") in the daily run and a run by hand, needed by `CI result`. It runs `pnpm audit:dependencies` (`scripts/audit-dependencies.mjs`, judged by `scripts/lib/dependency-audit.mjs`): `pnpm audit --prod --json` and `pnpm audit --dev --json`, which read the lockfile and ask the package registry; nothing is installed.
- **Chosen:** an advisory against a production dependency fails the job from the level `moderate`; lower ones, and every advisory against a development dependency, are printed as warnings (annotations of the run). An audit of the production dependencies that gave no report fails too: no answer is not a clean answer. **Not chosen:** `low` (advisories of that level often have no fixed version, and a daily run that is red for them teaches to ignore it); `high` (a moderate advisory against what the installation serves is work); failing on development dependencies (they have five advisories today, in `cross-spawn` through eslint and `js-yaml` through the client generator, and their update is #92's subject).
- **Chosen:** not on a pull request, so that an advisory published overnight does not stop an unrelated change; `CI result` allows a pull request that one skip. **Not chosen:** a workflow of its own, which `CI result` would not cover.
- What a failure looks like: a red daily run whose job "Audit of the dependencies" failed, with one error annotation per advisory (package, versions, fixed version, the advisory's address, the path by which it is a dependency).
- The five actions are pinned by the commit of a release, with the release in a comment: `actions/checkout` `3d3c42e5aac5ba805825da76410c181273ba90b1` (v7.0.1), `actions/setup-node` `8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce` (v7.2.0), `pnpm/action-setup` `73e46992e05b19abd31f2f3c20e0e7370d762115` (v6.1.1), `actions/create-github-app-token` `f418cff399f7aef4c2f0ad47e25ca7a6abbdd6fc` (v3.4.0), `actions/upload-artifact` `cf430e030ddbb5b0abf93d22962f4752f3646cd9` (v7.0.2). Each hash is what the action's repository gives for the major tag the workflow had, and for the named release. The test refuses a tag, an action that is not listed, and two commits of one action. No action was added.

### 4. One list of the generators

`pnpm generate:check` is `node scripts/generate-check.mjs`, which runs every `generate:<name>` script of `package.json` with `--check` (`scripts/lib/generators.mjs`), in order, and stops at the first that fails. A test holds that every `scripts/generate-*.mjs` has such a script.

### 5. The shell scripts copied from HealthyData

- `scripts/lib/healthydata-copies.mjs` lists the seven copies in `infra/docker/pki/` with HealthyData's paths, and compares each, byte for byte, with the file of the commit that the clone has checked out. `scripts/stack.mjs` does so in every start and update (`prepareStart`), after the sync and before any container changes or any secret is written.
- **Chosen:** a difference on `main` is a refusal, with the lines that differ: the stack's own images would run another script than the HealthyData beside them, among them the one that applies the schema; the daily run then goes red at the start of the smoke stack, and the copy is brought up to date in a pull request. On a readiness run of the smoke stack against another HealthyData branch it is a warning with the same text. **Not chosen:** a warning everywhere, which a rollout's log would bury; copying the files at build time from the clone, which changes how the images are built and is another issue's size.
- The seven copies equal HealthyData `main` at `f6071c6` today.
- `infra/docker/README.md` describes the check in place of the seven manual diff commands.

### 6. The scripts and the suites under the type checker

- `tsconfig.scripts.json` checks the `.mjs` files of `scripts/` and `tests/integration/` with `checkJs` and the strict options of `tsconfig.base.json`; `pnpm typecheck` ends with `pnpm typecheck:scripts` (`scripts/typecheck-scripts.mjs`). `@types/node` became a development dependency of the root (the version the workspaces already have; the lockfile gains the root's entry, and `optional: true` on two snapshots, `@mswjs/interceptors` and `msw`, which pnpm derives).
- **Chosen:** the checker is on for all 122 files, and the 51 that do not pass yet are listed in `scripts/typecheck-pending.json`. An error in any other file fails the check; a listed file that passes fails it until it leaves the list; a test holds the number of listed files, which only goes down. 71 files pass: the 13 new ones of this change, 32 that got their JSDoc types here, and 26 that passed already (five more files were changed and still wait: `scripts/stack.mjs`, `scripts/lib/stack-command.test.mjs`, and `make-formatting-model.mjs`, `operations-smoke.mjs`, and `smoke-suite.mjs` under `tests/integration/`). **Not chosen:** typing all of it in this pull request (2,781 errors remain in the 51 files, among them the three large suites and `scripts/stack.mjs`), or `// @ts-nocheck` per file, which has no count and no pressure to shrink.
- Where typing a file needed code instead of a comment, the change is equivalent at run time: `?? ''` on a capture group that always takes part in its match or on an index that was just found (`archi-hints.mjs`, `archi-icons.mjs`, `production-settings.mjs`, `compose-text.mjs`), a property left out instead of passed as `undefined` to a parameter with a default (`stack-secrets.mjs`), and an explicit miss instead of the key `'undefined'` (`access-expectations.mjs`). Two test files got such fallbacks too: `calls[0] ?? ''` in `mailpit.test.mjs`, and `folders.get('apps') ?? []` with `?.size` in `repository-layout.test.mjs`. `scripts/generate-app-api-client.mjs` builds the app without its `editor` and `templates` to read the contract, as it always did; that is now a visible cast.
- `eslint.config.mjs`: `@typescript-eslint/no-floating-promises` applies to the same files, listed or not, with the types of `tsconfig.scripts.json`. It found nothing to fix.
- `scripts/lib/smoke-runner.mjs` is the smoke suite's runner, taken out of `tests/integration/smoke-suite.mjs` so that it has tests. Its `assert` takes `true` or `false` and refuses anything else (a promise that was not awaited, an object, `undefined`); a step has the status `passed`, `skipped`, or `failed`, and a skipped step is not a passed one; the suite fails when a step failed or fewer than `MINIMUM_PASSED_STEPS` (150) passed. Seven calls of `assert` that could hand it `undefined` from an optional chain or a property got `=== true`; a type-aware pass over all 629 calls found no other argument that is not a boolean at run time.
- **Chosen:** a floor of 150, just under the number of steps that a run passes (163 on this branch, none skipped), so that a branch that is merged beside this one cannot fail on it. It is raised when the suite grows.
- `stack-smoke.json` has `status` per step in place of `ok` and `skipped`; nothing in the repository read those.

## Tests

Each of these fails with the mutation named (all tried):

- `ci-workflow.test.mjs`: `continue-on-error` on the lint step; the lint step or the GUI tests' step removed; `|| true` behind `pnpm test:gui`; an `if:` on the smoke suite's step; the classifier's pattern `^docs/` loosened to `^docs`; the classifier's `--no-renames` dropped; the checks skipped on `schedule` again; the audit's skip allowed on every event; the audit left out of `CI result`'s `needs`; an action by its tag.
- `stack-command.test.mjs` (the script run with a stand-in for `docker` and a stand-in HealthyData): the call of the comparison removed from `prepareStart`. `healthydata-copies.test.mjs` covers a difference of one byte, a file that HealthyData dropped, a copy that is gone, and that the commit is read, not the clone's working copy.
- `smoke-runner.test.mjs`: `assert` without its check of the type; skipped steps counted as passed.
- `dependency-audit.test.mjs` (the script also run with a stand-in for `pnpm`): the level raised to `high`; an unreadable production report turned into a warning.
- `typecheck-scripts.test.mjs`: the lint rule switched off (the test lints a text with a promise that nothing awaits, as a file of each folder). The judgement of the checker is tested for an error outside the list, a listed file that passes, and a listed file that is gone.
- `generators.test.mjs`: the list against the files, and the order with a stop at the first failure.

## Validation

- `pnpm check`: green. The generator check through the new list, the type check of the workspaces and of the scripts (71 of 122 files, 51 listed), lint, formatting, the documents, the architecture rules, 318 test files with 4,497 tests passed and 2 skipped, and the 6 performance files with 20 tests.
- The smoke suite on a new smoke stack, started through the changed `scripts/stack.mjs` (which compared the seven copies and went on) with HealthyData `main` at `f6071c6`: 163 of 163 steps passed, none skipped, through the new runner.
- The GUI tests were not run: no GUI flow, app-api route, or web source changed.
- `pnpm audit:dependencies`, run by hand against the registry: the five advisories against development dependencies as warnings, and one error (below).
- **Not verified, and not verifiable before the pull request's own run and the first daily run:** that the workflow parses and its expressions evaluate as the tests assume (the tests read the file and run its two scripts; GitHub's own evaluation of `if:` and `needs` is not run locally); that the pinned commits resolve on the runner; that `dependency-audit` reaches the registry from the runner; the duration that `checks` adds to the daily run; and who is notified of a failed scheduled run.

## Known limitations and follow-up

- **The daily audit will be red from its first run.** `pnpm audit --prod` reports one high advisory today, against `dompurify` 3.4.18 in the web (GHSA-hrxw-jjj6-2g2j, fixed in 3.5.0), published after the review's count of a clean production tree. This change updates no dependency; the update is issue [#377](https://github.com/SynArch-NL/WebArchi/issues/377). Until it is merged, the daily run and a run by hand are red for this reason alone, and a break of `checks` or of the smoke suite does not change their colour.
- 51 files wait for their types (`scripts/typecheck-pending.json`), with 2,781 errors: the three smoke suites and the measurements under `tests/integration/`, `scripts/stack.mjs`, and the libraries and tests of the stacks. They are still linted, also by the rule against floating promises, which sees less where a value is `any`. Their types are issue [#380](https://github.com/SynArch-NL/WebArchi/issues/380).
- The production stack and the demo start through the same `prepareStart` as the preview; the command-level test of the refusal runs the preview and the smoke stack only, as a hosted stack is built from a clean checkout, which a test cannot give it.
- A failed daily run is found by whoever looks at the runs or is notified by GitHub; this change adds no notification of its own. That a failed daily run reaches someone the same day is issue [#381](https://github.com/SynArch-NL/WebArchi/issues/381), which waits for a decision.
- The floor of the smoke suite is a number kept by hand; it does not rise by itself when steps are added.

## Corrected after the review

The review of the pull request (round 1; `commit-summary-320-review-fixes.md`) found statements here that were factually wrong or that the rules of the repository do not allow, and they are corrected above; nothing else changed:

- section 6: the counts of the 71 files that pass (13 new, 32 typed here, 26 that passed already, where it said 15 and 35), the lockfile's change (also `optional: true` on two snapshots), and the two test files that got fallbacks;
- section 1: the reason against a run on every merge no longer rests on how many runners there are or how many merges a day has;
- "Known limitations and follow-up": the issues of the follow-up work are linked (#377, #380, #381).

Section 1 and section 2 describe the first commit as it was: since the review fixes the daily smoke run no longer waits for green checks, and the test no longer lists the steps of the lock or the order of the setup.
