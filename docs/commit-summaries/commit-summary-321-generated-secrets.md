# Commit summary: a stack script never generates a secret anew over a stack that has its volumes (#321)

## Scope

Issue #321, a medium finding of the quality review 2026-12 (#333). The folder `.cache/` holds a clone that can be made again next to what cannot: the generated secrets of the preview, the production stack and the demo, their settings and credentials, and by default production's backups. The generators wrote a new value whenever a file was missing, on every action, `stop` included; the issue also lists smaller points in the same scripts.

The branch is `fix/321-secrets-not-generated-anew` from `main` at `7ff3b19`.

**Corrected after the review of the pull request** (`commit-summary-321-review-fixes.md`, which changed nothing else in this summary). Three statements below describe this commit and no longer hold for the branch:

- "The stack lock": the three changes to the lock's check were taken back, and the lock is as on `main`. They wait for a decision in [#369](https://github.com/SynArch-NL/WebArchi/issues/369). Only the header of `scripts/stack-lock.sh` stays, and says what the lock covers on `main`. With it go the sentences on a session for `down`, `destroy`, and the sync under "Documents", four rows of the table of mutations (the two on `stackLockProblem` and `stack-lock.sh`, `healthydata-sync.mjs`, and `stack.mjs` checks `up`, `update` and `reset` only), and the first known limitation.
- "whatever the action", for a lost secret: `stop`, `down`, and `destroy` read no generated file since the review fixes, and go on.
- "`composeEnv` hands `generate` and the flag to every generator": `scripts/lib/stack-secrets.mjs` does since the review fixes, and the test of the script's text that this summary names for `startCa` was replaced by tests that run the script.

## The finding, reproduced

Per generator, a unit test in which the stack's volume is there and the file is missing. Against `main` each of them wrote a new value silently (25 failing tests before the fix):

| File, `.cache/<stack>-…` | Generator | On `main`, with the file missing |
| --- | --- | --- |
| `ca-password` | `caProvisionerPassword` (`scripts/lib/pki.mjs`) | written anew on every action |
| `ca-fingerprint` | `compareFingerprints` and `pinFingerprint` (`scripts/lib/pki.mjs`), at a start | whatever root the CA served was pinned |
| `session-key` | `sessionKey` (`scripts/lib/app-api-secrets.mjs`) | written anew on every action |
| `admin-password` | `bootstrapAdminPassword` (`scripts/lib/app-api-secrets.mjs`) | written anew on every action |
| `postgres-password` | `postgresPassword` (`scripts/lib/healthydata-database.mjs`) | written anew by the actions that start the stack |

These are all the files under `.cache/` that a script generates when they are missing, for the preview, the production stack and the demo alike; the smoke stack's values are fixed and never generated. The other files there are the user's (settings, credentials, notes), which a start already requires; the exports under `.cache/pki/` and the HealthyData clone with its state, which the next start makes again; and `preview-install-profile` (below, under follow-up).

## Changes

### The generated files belong to the volumes

- **`scripts/lib/secret-file.mjs`:** `generatedOnce` is the one place that reads or writes a generated secret. A file with a value is returned, and Docker is not asked. A missing or empty file is written only when the Docker volume that depends on it is not there (a first start, or after a removal of the stack with its volumes); while the volume is there, it throws a message that names the file, the volume, and the way out, whatever the action. An action that starts nothing writes no file and gets `UNUSED_SECRET_PLACEHOLDER` for a stack that has neither file nor volume, as `postgresPassword` did already; the other three generators wrote files on `stop` and `down`. Docker's answer comes from `inspectVolume` (`scripts/lib/demo-reset.mjs`), which throws on any answer but "there" and "not there", so the action stops then too.
- **Which volume counts:** `ca_data` for the CA's provisioner password (`caDataVolume`, new in `scripts/lib/pki.mjs`); `healthydata_postgres_data` for PostgreSQL's bootstrap password, and for the session key and the first admin's password, which no volume holds but which belong to the users in OneDB.
- **`--new-secret <name>`** (`newSecretFlags`): `up` and `update` of the three stacks write a lost `session-key`, `admin-password` or `postgres-password` anew when asked. It replaces a missing or empty file; a file with a value is refused, not overwritten. Any other action, the smoke stack, and any other name are refused before anything changes. The CA's password is not among the names.
- **The CA's password** is recovered, not replaced: the step-ca image keeps the password that it was initialised with in the CA's volume (`secrets/password`), so the message and `infra/docker/README.md` give the command that reads it back.
- **The pin of the CA's root** (`compareFingerprints`, `established`): `startCa` in `scripts/stack.mjs` asks whether the CA's volume is there before it starts the CA. A CA without a pin whose volume was there is no first start: the start stops with the CA alone running, names the fingerprint that it serves, and says to restore the file or to write that fingerprint into it once it is compared with the root that the installation trusts. The refusal of another root than the pinned one now says the same, where it said to remove the pin and update, which would have pinned whatever answered.
- **`scripts/stack.mjs`:** `composeEnv` hands `generate` and the flag to every generator. The demo's reset writes its new first password after it has removed OneDB's volume, which is a first start for that file and needed no change.

A first start (no volumes, no files) generates as before. `destroy` and `reset` of the preview and `reset` of the demo remove the volume before the next start, so they need no flag. The smoke stack returns its fixed values before anything is asked, so the smoke run and CI make no extra call; a start of another stack makes one `docker volume inspect` more (the CA's volume), and one per missing file.

### The stack lock

- **A process that outlived its session** passed the check on `STACK_LOCK_HELD` alone, which it keeps after the lock is freed. Fixed: `scripts/stack-lock.sh` also exports `STACK_LOCK_PID`, the process that holds the lock (the session's `flock`, or the holder of a CI step, written to `GITHUB_ENV` beside the name), and `stackLockProblem` (`scripts/lib/stack-lock.mjs`) takes the lock for held only while that process runs. The script's own shortcut for a session inside a session asks the same, so such a process takes a session of its own.
- **The sync of the HealthyData clone by itself** (`scripts/healthydata-sync.mjs`, `pnpm healthydata:sync`) had no check. Fixed: it loads `scripts/lib/require-stack-lock.mjs` first.
- **`down` needed no lock.** Fixed: `down` and `destroy` need it as `up` does, since they remove a stack that a session of the same checkout or another worktree may be using. `stop`, `certificate`, `status` and `backup` need none.
- **The lock's header** (`scripts/stack-lock.sh`) says what the lock covers and what it does not; `scripts/lib/stack-lock.mjs` lists the paths with the check.

### The checkout that production and the demo build

- **`.dockerignore`** matched most of its patterns at the root only, so an ignored file in a folder that an image copies, such as `apps/web/.env.local`, which the web's build reads, reached the image without `git status` showing it. It now leaves out, at any depth, everything that `.gitignore` ignores.
- **`scripts/lib/production.mjs`:** `checkoutProblem` asks `git status --porcelain --ignored` and refuses an ignored path that the root `.dockerignore` does not leave out (`ignoredInBuild`, `leftOutOfBuild`, `dockerignorePatterns`), which also covers a file that only an exclude file of the machine ignores. A `.dockerignore` with an exception (`!`) is refused, as the reader has none.

### The backups

- The default folder stays `.cache/production-backups`. `backup` now says, each time it uses the default, that a clean of ignored files removes the folder and that `WEBARCHI_PRODUCTION_BACKUP_DIR` names another; `docs/testing.md` has a new section "What `.cache/` holds", and `.gitignore` says that the folder is not a cache alone.

### Recorded, not changed

- `up` and `update` are one action under two names; the smoke stack's command name is `test`; the modules named after the preview (`preview-mail.mjs`, `preview-web.mjs`, `preview-settings.mjs`) serve the hosted stacks too. Other tools and documents use these names; the header of `scripts/stack.mjs` and ADR-0018 now say so.

### Documents

- **`docs/adr/0018-production-stack.md`:** the decision "The generated files belong to the volumes" (#321), with the alternatives.
- **`docs/testing.md`:** "What `.cache/` holds" (new); the preview's `down` and `destroy` in a session; the sync by itself in a session; the checkout rule; the lock's paragraph under "CI".
- **`infra/docker/README.md`:** "A lost file of a stack" (new), with the way out per file; the pin; the sync of the one-time step in a session.
- **`AGENTS.md`, `README.md`:** `destroy` of the preview in a session, and the actions that need the lock.

## Tests

In `scripts/lib/`: `secret-file.test.mjs`, `pki.test.mjs`, `app-api-secrets.test.mjs`, `healthydata-database.test.mjs`, `stack-lock.test.mjs`, `production.test.mjs`. Every existing test of a generator now passes a stand-in for Docker's answer, so that no unit test asks Docker.

Each of these changes to the code makes tests fail:

| Change | Failing tests |
| --- | --- |
| `generatedOnce` no longer refuses while the volume is there | 21 |
| `compareFingerprints` pins without looking at `established` | 1 |
| `stackLockProblem` takes the variable alone | 7 |
| `stack-lock.sh` takes the variable alone for a session inside a session | 1 |
| `checkoutProblem` takes ignored paths | 1 |
| `.dockerignore` has `.env.*` at the root only | 2 |
| `healthydata-sync.mjs` without the check | 2 |
| `stack.mjs` checks `up`, `update` and `reset` only | 2 |
| an action that starts nothing writes the file | 5 |
| `--new-secret` overwrites a file with a value | 6 |

## Validation

- `pnpm check`: passed (3,770 unit tests, 2 skipped; the performance tests 20 of 20), before this summary was added; the summary itself with `prettier --check` and `pnpm docs:check`.
- The smoke stack from this branch, one session from `pnpm stack:test:up` to `pnpm stack:test:down`, with `pnpm healthydata:check` and `pnpm smoke:integration`: 161 of 161 steps passed, and the teardown removed the stack's volumes under the lock. HealthyData `main` at `f6071c6`. No GUI specs: the change touches no GUI flow.
- The step that reads the CA's password back was run against a throwaway CA in a volume of its own, initialised as the compose files initialise theirs, without a network, and removed afterwards.
- Not run: any action against the preview, the production stack or the demo. The refusals are proven by the unit tests with a stand-in for Docker, and `startCa`'s question for the CA's volume by a test of the script's text. The lock's CI mode is proven by the unit test that runs `scripts/stack-lock.sh --ci` with a stand-in for the job's files, not by a CI run.

## Known limitations and follow-up

- A process ID that the system gives out again would pass the lock's check for a process that outlived its session by long.
- A first start that stops between the CA's start and the pin leaves a CA's volume without a pin; the next start stops and names the fingerprint to write, as for a lost pin (`infra/docker/README.md`).
- A later change that adds a generated file to stacks that have their volumes must say how the file is first written; `--new-secret` is the form for it.
- Found, not changed here: a lost `.cache/preview-install-profile` makes the next plain update of a preview that had `demo` install `empty`, which removes the demo model. The file is no generated secret and is absent on a preview that never chose a variant, so the volume does not tell a lost file from that. `docs/testing.md` now names it. It is issue [#370](https://github.com/SynArch-NL/WebArchi/issues/370).
- #288 (the order of the preview's reset) is not part of this.
