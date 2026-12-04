# Commit summary: the review fixes of the generated secrets (#321)

## Scope

The review of pull request #364 (issue #321), round 1, "Claude review": three reviewers (correctness; security and tests; documents and rules), then a refutation of every finding. Seventeen candidates; three were refuted as duplicates of another, and fourteen hold: four P2 and ten P3. This workset handles all fourteen. Four of them concern the stack lock and are settled by taking the lock's changes out of this pull request; ten concern the generated secrets and the rest, and are fixed here.

The earlier summary, `commit-summary-321-generated-secrets.md`, got one paragraph that names the three statements in it that no longer hold for the branch, and the link to #370; nothing else in it changed.

## The lock's changes are taken back

How the lock is taken and checked touches everyone who takes this repository's lock, and the first form broke the teardown of an interrupted smoke session (finding `correctness-1`): the session's `flock` ends at a signal to the session's process group, while the inner shell still runs its `EXIT` trap, whose `pnpm stack:test:down` was then refused, so the smoke stack stayed up on its fixed ports. The three points of the issue on the lock are now issue [#369](https://github.com/SynArch-NL/WebArchi/issues/369), which waits for a decision. No change to the generated secrets depended on a change to the lock: the script tests pass with the lock as on `main`.

Back to the state of `main`:

| File | What was taken back |
| --- | --- |
| `scripts/lib/stack-lock.mjs` | The whole file: the check on `STACK_LOCK_PID` and a running holder, and the wider messages. |
| `scripts/lib/stack-lock.test.mjs` | The whole file, with the tests of the above. |
| `scripts/lib/require-stack-lock.mjs` | The whole file (a comment). |
| `scripts/healthydata-sync.mjs` | The whole file: the stand-alone sync has no lock check again. |
| `scripts/stack-lock.sh` | The code: no `STACK_LOCK_PID`, and the shortcut for a session inside a session goes by the variable. The header stays, rewritten to what the lock covers on `main`, with the three known points and #369. |
| `scripts/stack.mjs` | The lock requirement of `down` and `destroy`, and its comment. |
| `AGENTS.md`, `README.md` | The whole files: `destroy` of the preview without a session, and the list of actions that need the lock. |
| `docs/testing.md` | `stack:test:down`, the preview's `down` and `destroy`, and the stand-alone sync without a session; the lock's paragraph under "CI", which now ends with one sentence on the header and the three known points with #369. |
| `infra/docker/README.md` | The sync of the one-time step without a session. |

ADR-0018 and the compose files held no sentence on the lock's changes.

This settles `correctness-1` (P2, the interrupted session), `correctness-4` (the stand-alone sync on a host without the lock), `docs-rules-4` (the preview's compose file gives `destroy` without a session, which is right again), and the lock's half of `docs-rules-7`.

## The findings on the generated secrets

- **`docs-rules-1` (P2): the demo's reset removed OneDB's volume before a lost pin of the CA's root was refused.** The reset's check now refuses a lost pin too (`lostPinProblem` in `scripts/lib/pki.mjs`: no pin while the CA's volume is there), with the generated secrets, before it builds or removes anything. The secrets and the pin are checked first, before the settings and the checkout, so that a lost file is named first.
- **`security-tests-1` (P2): no test ran a generator with its real question to Docker.** `scripts/lib/stack-command.test.mjs` (new) runs `scripts/stack.mjs` itself with a stand-in for `docker` on the `PATH`, which answers `docker volume inspect` from a list, and a temporary folder for the scripts' files. For that, `WEBARCHI_CACHE_DIR` names another folder than `.cache/` (`cacheDirectory` in `scripts/lib/healthydata.mjs`); the script says so on every run with it, and the documents say that it is for these tests alone.
- **`security-tests-2` (P2): the wiring in `scripts/stack.mjs` was held by a test of the script's text.** The four generators are called in one place, `generatedSecretsEnv` (`scripts/lib/stack-secrets.mjs`, new), by the kind of the call (`start`, `check`, `read`, `halt`), which has no default; a start refuses the placeholder of the other actions as a secret. `scripts/stack.mjs` names the kind at each call. The test of the text is gone; the command-level tests run `stop`, `down`, `destroy`, `certificate`, `reset`, `up`, and `update`, and each wrong wiring that the finding lists fails tests (below).
- **`correctness-2`: a stack with a lost file could not be stopped or removed through the script.** `stop`, `down`, and `destroy -- --confirm` go on: they read no generated file and ask Docker for no volume. What Compose needs to read the compose file for them is one variable, PostgreSQL's password (`${WEBARCHI_POSTGRES_PASSWORD:?}`), which gets a placeholder; the three Compose secrets need no variable for these actions (found by `docker compose config` and a dry run of `stop` and `down` under a project name that no stack has). None of the three needs a secret's value. This departs from the letter of the issue's criterion ("every action stops"); ADR-0018 records it as a choice, with what was not chosen. Every action that starts, changes, or reads the stack keeps refusing, and a `reset` refuses before it removes anything.
- **`correctness-3`: `--new-secret` wrote its file before the action's other refusals.** A start writes no secret until every refusal that comes before the stack changes has passed (the other secrets, the settings and credentials, the changed checkout): the generators hand their write to the start, which runs it just before the CA starts. A stopped update has changed no file, and one refusal names every lost file.
- **`security-tests-3`: a restored secret with an open mode was read without a word.** A generated secret is read only from a file that its owner alone may read and write; another mode is refused with the `chmod 600` that corrects it, as for the user's own secret files. The messages that say to restore a file name the mode.
- **`security-tests-4`: the removal before the write had no test.** It has one: an empty file with mode 0644, written anew, ends with mode 0600.
- **`security-tests-5`: the clean-checkout rule saw neither untracked nor ignored files with `status.showUntrackedFiles=no`.** `checkoutProblem` passes `--untracked-files=normal`. Not `all`, which the finding proposed: it lists every file of an ignored folder such as `node_modules` by itself.
- **`security-tests-6`: the lost install variant of the preview had no issue.** It is [#370](https://github.com/SynArch-NL/WebArchi/issues/370), linked from the first summary and from `docs/testing.md` ("What `.cache/` holds"). No code.
- **`docs-rules-2`: the documents said for the pin what holds for the secrets only.** `docs/testing.md`, `infra/docker/README.md` ("A lost file of a stack"), and ADR-0018 now say: a lost pin stops a start once the CA alone runs, and the demo's reset before it removes anything; `stop`, `down`, `destroy`, and `certificate` do not ask for it; a start asks Docker for the CA's volume every time.
- **`docs-rules-7`, the half on the generated files: the index did not show the decision.** `docs/adr/README.md` has a row "The generated files of a stack" in the second table, directly after "The demo stack beside production".

Not fixed: none.

## Behaviour that changed in this workset

- `stop`, `down`, and `destroy` of the preview, the production stack, and the demo read no generated file, ask Docker for no volume, and hand Compose a placeholder for PostgreSQL's password and no value for the three Compose secrets, also when the files are there.
- `up` and `update` write a generated secret (a first start's, or one asked for with `--new-secret`) only after every refusal before the stack changes; before, each was written as it was read.
- One refusal names every lost secret, where the first one stopped the action.
- A generated secret in a file that its group or others may read or write is refused by `up`, `update`, `reset`, and `certificate`.
- A start refuses a secret file that holds the placeholder text.
- The demo's `reset` refuses a lost pin of the CA's root, and checks the generated files and the settings before the checkout.
- `--new-secret` is refused a second time where the secrets are made, for every call but a start's.
- The clean-checkout rule lists untracked and ignored files whatever Git's configuration says.
- `WEBARCHI_CACHE_DIR` moves the scripts' folder, with a warning on every run of `scripts/stack.mjs`.
- The lock is as on `main`: `down`, `destroy`, and the stand-alone sync need no session, and the check goes by `STACK_LOCK_HELD` alone.

## Tests

`scripts/lib/stack-command.test.mjs` (new, 49 cases) and `scripts/lib/stack-secrets.test.mjs` (new); additions to `secret-file.test.mjs`, `pki.test.mjs`, and `production.test.mjs` (the checkout rule against a scratch repository with Git configured to hide untracked files). The command-level tests can reach no real Docker: the stand-in is first on the `PATH` and is asked for before anything runs, and `DOCKER_HOST` names a socket that does not exist.

Each of these changes to the code makes tests fail:

| Change | Failing tests |
| --- | --- |
| `stop` takes its variables as a start does | 4 |
| `stop` reads the secrets as `certificate` does | 3 |
| `destroy` reads the secrets | 2 |
| `up` takes its variables as a check does (the placeholder for a first start) | 8 |
| `up` never runs the write | 5 |
| a start does not refuse the placeholder | 4 |
| `--new-secret session-key` handed to another secret | 17 |
| the names of `--new-secret` never handed on | 6 |
| the names of `--new-secret` checked, not assigned | 6 |
| `--new-secret` allowed for `reset`, `stop`, and `down` | 6 |
| the generator's default never asks Docker | 10 |
| no removal before the write | 1 |
| the mode of a secret file is not checked | 1 |
| a generator writes at once, though the start asked for the write | 19 |
| the demo's reset does not ask for the pin | 1 |
| the check never asks for the pin | 4 |
| `lostPinProblem` takes a volume that is there for a first start | 5 |
| the demo's reset does not check the generated files | 6 |
| the preview's reset does not check them | 1 |
| `certificate` takes its variables as `stop` does | 2 |
| `git status` without `--untracked-files=normal` | 2 |
| `startCa` does not ask for the CA's volume before the CA starts | 1 |
| `stop`, `down`, and `destroy` hand on the secrets | 10 |

## Validation

- The script modules' tests (`scripts/lib`): 40 files, 705 tests passed, 2 skipped. Each change of the table above was applied to the worktree by itself, the tests run, and the file restored.
- `pnpm check`: passed (3,900 unit tests, 2 skipped; the performance tests 20 of 20), after the last change to code and before this summary was added; the summary itself with `prettier --check` and `pnpm docs:check`.
- The smoke stack from this branch, one session from `pnpm stack:test:up` to `pnpm stack:test:down`, with `pnpm healthydata:check` and `pnpm smoke:integration`: 161 of 161 steps passed, and the session's `EXIT` trap removed the stack with its volumes, `down` needing no lock, as on `main`. HealthyData `main` at `f6071c6`. No GUI specs: the change touches no GUI flow.
- What Compose needs for `stop` and `down`: `docker compose config` on the three compose files, and a dry run of `stop`, `down`, and `down --volumes` on the preview's, under a project name that no stack has, with PostgreSQL's variable alone. It read the files and touched no stack.
- Not run: any action against the preview, the production stack or the demo; the behaviour of their actions rests on the tests that run the script with a stand-in for Docker. An interrupted session against a real stack was not run either: with the lock as on `main`, the teardown needs no lock, and the question moves to #369.

## Known limitations and follow-up

- The lock's three points: [#369](https://github.com/SynArch-NL/WebArchi/issues/369).
- A lost install variant of the preview: [#370](https://github.com/SynArch-NL/WebArchi/issues/370).
- By decision, not open work: the demo's reset refuses a lost `demo-admin-password`, though it writes that file anew itself once OneDB's volume is gone. Its check is the one of a start, and the file is restored, or written anew by an update, first.
