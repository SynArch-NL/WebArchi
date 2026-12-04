# Commit summary: the second review's fixes of the generated secrets (#321)

## Scope

The review of pull request #364 (issue #321), round 2, "Claude review", of the commit with the first round's fixes: two reviewers (behaviour; tests and documents), then a refutation of every finding. Nineteen candidates; fourteen were refuted, and five hold: two P2 and three P3. This workset handles all five; one of them leaves a limitation, named below.

The earlier summaries are unchanged. One sentence of `commit-summary-321-review-fixes.md` no longer holds for the branch and is corrected here instead: "What Compose needs to read the compose file for them is one variable, PostgreSQL's password". Compose needs a value for every variable that the compose file requires, which are five for the preview (finding `td2-1`).

## The findings and what changed

| Finding | Severity | What changed |
| --- | --- | --- |
| `beh2-1`: `stop`, `down`, and `destroy` still read the pin of the CA's root, and an empty or damaged pin file stops all three | P2 | The three actions read no file of the stack at all any more. `scripts/stack.mjs` builds their environment in `haltEnv`, from the caller's own environment and `haltVariables` (`scripts/lib/stack-secrets.mjs`), which takes no folder to read from. Before, they read the pin, the settings, the credentials, and the state of HealthyData's sync, the last three leniently; now a missing, empty, or damaged file of any of these stops none of them. |
| `td2-1`: the tests' stand-in for `docker` accepts an environment that Compose refuses; after a clean of `.cache/`, the preview's `stop`, `down`, and `destroy` hand Compose an empty `WEBARCHI_ACME_EMAIL`, which the compose file requires | P2 | `haltVariables` gives a placeholder to every variable that the stack's compose file requires (written `${NAME:?...}`): PostgreSQL's password, HealthyData's revision and Node image, the stack's web name (`<stack>.invalid`), and for the preview the ACME account's e-mail. A unit test reads each `infra/docker/docker-compose.*.yml`, collects the required variables, and fails when `haltVariables` lacks a value for one, or when a compose file belongs to no stack. The stand-in now refuses a `compose` call while a variable that the file named by `--file` requires is unset or empty, with Compose's message, so the command-level tests of every action see it. |
| `beh2-2`: a start that stops at the pin check has already written its secrets, against "a start that stops has changed no file" | P3 | The documents now say what the code does; the order stays. **Chosen:** the secrets are written once every refusal that comes before the stack changes has passed, and before the CA starts; the check of the pin, which needs the running CA, comes after the write. A first start has no pin until its CA runs, and the CA's volume must never exist without its password on file, which is the loss that the issue is about. **Not chosen:** the write after the pin check: a first start that is interrupted between the CA's start and the write would leave a CA's volume whose password is on no file. **Not chosen:** refusing a lost pin before the CA starts, for the starts too: the stopped start names the fingerprint that the CA serves, which is the documented way to write the pin again. ADR-0018, `infra/docker/README.md`, and the headers of `scripts/stack.mjs` and `scripts/lib/stack-secrets.mjs` are corrected, and a test holds that a start that stops at the pin has its secret on file. |
| `td2-2`: two wrong wirings pass every test: the preview's `reset` taking its variables as `certificate` does, and a start writing its secrets before the changed-checkout refusal | P3 | The preview's `reset -- --confirm` has a case for each missing file of the user (`preview-settings`, `preview-dns-credentials`, `preview-mail-credentials`): refused before Docker is asked anything. The order of a start is now one function, `startVariables` (`scripts/lib/stack-secrets.mjs`): read the variables, run the other refusals, then write; `up` hands it the changed-checkout refusal, and unit tests hold the order and that a refusal leaves the write out. `scripts/stack.mjs` no longer calls the write itself. |
| `td2-3`: the demo's `reset` does not check "everything that the start after the removal would refuse": a pin of another root than the CA serves still stops the start after OneDB's volume is gone | P3 | The reset's check now compares the pin with the root that the running CA serves (`requirePinOfRunningCa` in `scripts/stack.mjs`: whether the CA's container runs, then its root by `compose exec`, as a start reads it) and refuses a difference before it builds or removes anything. A CA that does not run cannot be asked without starting it, so that case stays, and ADR-0018, `docs/testing.md`, and `infra/docker/README.md` say exactly what is checked. The first summary's sentence "The four generators are called in one place" leaves out the demo reset's own call of `bootstrapAdminPassword`, after OneDB's volume is gone; that call is unchanged. |

Not fixed: none. Left as a limitation: the last case of `td2-3`, below.

## Changes of behaviour

- `stop`, `down`, and `destroy -- --confirm` of the preview, `stop` of the production stack and the demo, and `down` of the smoke stack read no file under `.cache/`. An empty or damaged pin, settings, credentials, or sync state no longer stops them, and the warning "could not be read; ... stay empty for this action" is no longer printed by them.
- Those actions hand Compose placeholders instead of the installation's values: the web name is `<stack>.invalid` also when the settings name one, HealthyData's revision is `unknown` also when a sync state names one, and the preview's ACME e-mail is the placeholder; the pin, the mail's variables, the trusted proxy, the DNS token, and `WEBARCHI_REVISION` are not set by the script (the compose files give each a default). No container is created by these actions, so none takes a placeholder.
- The demo's `reset` asks Docker whether the CA runs and, when it does, reads its root, and refuses a pin of another root with the message of a start, before the checkout is checked and before anything is built or removed.
- A start is unchanged in what it does and in which order; only the code that holds the order moved.

## Tests

`scripts/lib/stack-secrets.test.mjs`: the required variables of each compose file against `haltVariables` (four stacks), that every compose file belongs to a stack, that the placeholders hold no secret, pin, or name of an installation, and the order of `startVariables`. `scripts/lib/stack-command.test.mjs`: the stand-in's refusal itself (each required variable of the preview's file, unset and empty); `stop`, `down`, and `destroy` of the preview, `stop` of production and the demo, and `down` of the smoke stack with an empty pin, damaged settings, credentials, and sync state, and empty secret files open to others; the preview's reset without each of the user's files; a start that stops at the pin with its secret on file; the demo's reset with a pin of another root, with the pinned root, and with a CA that does not run.

Each of these changes to the code makes tests fail:

| Change | Failing tests |
| --- | --- |
| `stop`, `down`, and `destroy` read the pin | 6 |
| they read the state of HealthyData's sync | 6 |
| they read the preview's settings | 3 |
| no placeholder for the ACME e-mail | 11 |
| no web name for `stop` of production and the demo | 7 |
| no Node image for these actions | 18 |
| the preview's `reset` takes its variables as `certificate` does | 3 |
| `startVariables` writes before the refusals | 2 |
| the demo's reset does not compare the pin with the running CA | 2 |

With the code of the first round and the new stand-in, the cases of `stop`, `down`, and `destroy` after a clean of `.cache/` fail with "required variable WEBARCHI_ACME_EMAIL is missing a value": the stand-in sees what the finding describes.

## Validation

- The script modules' tests (`scripts/lib`): 40 files, 728 tests passed, 2 skipped. Each change of the table above was applied to the worktree by itself, the two test files run, and the file restored.
- `pnpm check`: passed (3,923 unit tests, 2 skipped; the performance tests 20 of 20) at its second run; the first run failed one timed test of the app-api (`test/session-routes.test.ts`, a sign-in by a one-time code, at its limit of 5 s) while the machine was loaded, which passed alone and in the second run and which this workset does not touch. Run, after the last change to code and before this summary was added; the summary itself with `prettier --check` and `pnpm docs:check`.
- The smoke stack from this branch, one session from `pnpm stack:test:up` to `pnpm stack:test:down`, with `pnpm healthydata:check` and `pnpm smoke:integration`: 161 of 161 steps passed. HealthyData `main` at `f6071c6`. The session's teardown is the one run of Compose with the new environment of `down`: it removed the smoke stack with its volumes. No GUI specs: the change touches no GUI flow.
- Compose itself was not run for what `stop`, `down`, and `destroy` of the preview, the production stack, and the demo need: no `docker` or `docker compose` command was run in this round, also no `config` or dry run. What stands in for it: the compose files as read (a variable written `${NAME:?...}` is required, set and not empty, for every command that loads the file; `${NAME:-default}` and `${NAME}` are not), the unit test that holds `haltVariables` against those files, the stand-in's refusal in the command-level tests, and the smoke stack's teardown above, whose compose file requires three of the same variables. That Compose asks nothing more of these commands than the required variables (the Compose secrets with `environment:` in particular) rests on the first round's runs and on the smoke stack's teardown, not on a run in this round.
- Not run: any action against the preview, the production stack, or the demo.

## Known limitations and follow-up

- The demo's `reset` with a pin of another root than the CA serves, while the CA does not run (a demo that was stopped): the check cannot read the root without starting the CA, so the reset removes OneDB's volume and the start after it stops at the pin. The demo then starts, with the fresh database that the reset was for, once the fingerprint that the start names is checked and written into the file and the update is run. It is reported for an issue; none is opened by this workset.
- The lock's three points: [#369](https://github.com/SynArch-NL/WebArchi/issues/369). A lost install variant of the preview: [#370](https://github.com/SynArch-NL/WebArchi/issues/370).
