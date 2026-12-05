# Commit summary: the review fixes of the kept variant of a failed preview update (#401)

## Scope

The fixes of the agent's own review of the pull request for issue [#401](https://github.com/SynArch-NL/WebArchi/issues/401). After the refutation, six findings held (two P2, four P3) and one candidate was refuted. The main one: an update with `--profile` that was interrupted (Ctrl-C, a signal) after its installer ran kept nothing and said nothing, as no `catch` runs when the process is killed while it waits for Docker Compose; the plain re-run that `docs/testing.md` advised then removed the demo model, the defect of #401 by another way. The fix changes the design: the update notes the variant before it starts any container and settles the note after, and the next action settles a note that an interrupted update left.

## Changes

- `scripts/lib/install-profile.mjs`: replaces `installerStartedWith` and `keepProfileOfFailedStart`.
  - `notePending` writes `.cache/preview-install-profile-pending` before any container starts, for an update of the preview with `--profile` only: the variant and the installer's container as it is (its ID and Docker's `StartedAt`), or `null` without one. When Docker cannot say, the update stops there, before any container changes.
  - `installerOutcome` tells whether the installer started since the note by the container's identity, not by a clock: `started` when its ID or `StartedAt` changed and its environment holds `WEBARCHI_INSTALL_PROFILE=<variant>`; `not-started` when nothing changed, for a container made anew that never started (`0001-01-01...`), for another variant, and when there was and is no container; `unknown` when the noted container is gone.
  - `settlePending` keeps the variant once the installer started with it and the earlier one otherwise, removes the note, and warns what the preview keeps, read from the kept file: the variant asked for, the earlier variant with the flag that switches it, or no variant, with what a plain update then does. When Docker or the note cannot say, the note stays and the result is `unknown`.
  - `settleEarlierPending` runs before a start chooses its variant: it settles an earlier note, and stops a plain update while that cannot be told (one with `--profile` goes on, its flag choosing). `forgetPending` removes the note.
  - `inspectInstaller` also returns the container's ID.
- `scripts/stack.mjs`: `prepareStart` settles an earlier note before `chooseProfile`; `up` notes before the CA's start and settles in one `catch` around the CA's start and the start of the whole stack, so a failure at the CA says what is kept too; a successful start keeps its variant and forgets the note; `down` of the preview settles a note before it removes the installer's container, never stopping the removal; `destroy` and `reset` forget the note with the volumes.
- `scripts/lib/stack-command.test.mjs`: the stand-in for Docker names the installer only to `docker ps --all`, as Docker lists an exited container only then. The switch `installer` holds the container as `<id> <StartedAt> <environment>`. At the start of the whole stack, `installer-started` replaces it, `inspect-fails-after` makes `docker inspect` fail from then on, and `interrupt` kills the script with that signal. `compose down` removes the container. Cases:
  - a failed update whose installer started keeps `demo`, and the plain update after it hands the installer `demo` again;
  - a container started again with an earlier `StartedAt` counts as started;
  - an installer that did not start, started with `empty`, was made anew and never started, or is not there keeps `empty` and says so in full;
  - a failure at the CA, with `demo` kept and asked for, says that `demo` is kept;
  - an update killed with SIGTERM or SIGINT leaves the note, and the next plain update keeps `demo`;
  - `down` after such an update settles it first;
  - when Docker cannot say, the note stays, a plain update stops before any `compose` call, and once Docker answers it keeps `demo`;
  - a note that cannot be read stops a plain update, and `--profile` chooses;
  - `destroy` forgets the note.
- `scripts/lib/install-profile.test.mjs`: `installerOutcome` with Docker's timestamps compared as text, `notePending` (only for a variant asked for on the preview; stops when Docker cannot say), `settlePending` with each message, and `settleEarlierPending`.
- `docs/testing.md`:
  - "Install variants": a paragraph below the table says how the note is written and settled, what a failed start says, that the next update or `down` settles an interrupted one, what happens when Docker cannot say, and that an update that stops before any container starts changes nothing and writes no note.
  - "What `.cache/` holds" names the note, and what to give when it is lost.
  - "The web's certificate" says that a plain re-run stops and asks for `--profile` when the variant cannot be told.
- `docs/commit-summaries/commit-summary-401-variant-of-failed-update.md`: its claim that an update that failed before its installer started "now says so" held only for a failure of the start of the whole stack; corrected there (docs-rules-1).

## The findings

- correctness-1 (P2, an interrupted update keeps nothing and says nothing): fixed by the note, which the next update or `down` settles. No signal handler: Node runs no JavaScript while `spawnSync` waits, so a handler would run only after Compose ended and would keep a SIGTERM that reaches the script alone from ending it; the note also covers SIGKILL and a host that goes down.
- correctness-2 (P3, the host's clock): fixed; the container's ID and `StartedAt` before the start are compared with those after it, as text.
- correctness-3 (P3, the message about the earlier variant): fixed; the message reads the kept file and says what is kept, and names the flag only when there is something to switch.
- security-tests-1 (P2, no test of `--all`): fixed; the stand-in names the installer only with `--all`, and dropping it fails six tests.
- docs-rules-1 (P3, "says so" for every failure before the installer): fixed; the documents now name the failure that writes no note and says only why it stopped, a failure at the CA now says what is kept too, and the first commit summary is corrected.
- docs-rules-2 (P3, Docker cannot say): fixed; the note stays and a plain update stops until Docker can say, which the documents and the messages say.
- Refuted: docs-rules-3 (no row in the decisions index); the behaviour is the issue's own, recorded in `docs/testing.md`.

## Validation

- Targeted: `pnpm exec vitest run scripts/lib/install-profile.test.mjs scripts/lib/stack-command.test.mjs` passes, 102 tests (the stand-in for Docker only; no Docker is reached).
- Mutations, each failing tests: `serviceContainer` without `{ all: true }` (6), no comparison of the noted container (3), a comparison of `StartedAt` by time (2), no settling before the start (4), before `down` (1), or in the `catch` (8), no note (11), no forgetting with the volumes (1).
- `pnpm typecheck:scripts`, ESLint, Prettier, and `pnpm docs:check` pass on the changed files; `pnpm check` passes on this tree.
- No stack was started and no smoke run was done: the change is in the stack script and its documents, tested with the stand-in for Docker; no preview was updated. No HealthyData commit was used.

## Known limitations and follow-up

- An update that stops before it starts any container (at HealthyData's sync, a missing role file, a refused copy, a lost secret) writes no note and changes no variant, and its message says only why it stopped; nothing was installed, so the next plain update installs the kept variant, as before.
- When `docker ps` cannot answer before the start, an update with `--profile` now stops before any container changes, where it went on before; Compose could not have started the stack either.
- A note whose installer container was removed before the note was settled counts as unknown, so the next plain update stops and asks for `--profile`: after a removal by hand, and after a `down` whose settling could not ask Docker (corrected by the second round of review fixes, `docs/commit-summaries/commit-summary-401-review-fixes-2.md`: this line first named the removal by hand alone); a note from a start without an installer container, settled after such a removal, counts as not started.
