# Commit summary: the third round of review fixes of the kept variant of a failed preview update (#401)

## Scope

The fixes of the third round of the agent's own review of the pull request for issue [#401](https://github.com/SynArch-NL/WebArchi/issues/401). After the refutation, all four candidates held (four P3); none was refuted. All four concern the guard of the second round, by which `down`, `destroy` and `reset` left the note of an update whose process still ran:

- A `down` that came after the running update's installer had started left the note and removed the installer's container, so that update could no longer tell that its installer started: every plain update stopped for good, or the earlier variant was kept and the next plain update removed the demo model again. At the round before, the same `down` kept `demo`.
- `destroy` and `reset` warned that the note stayed for the running update, and then removed it.
- A note whose process ID named another process (an ID taken again, a process of another user, another PID namespace) made `down` leave the note and remove the container, which the next update then could not settle.
- No test covered the check of the process itself.

The guard is removed, not repaired: `down`, `destroy` and `reset` settle the note at once again, as in the first round, and the case that the guard was for (a `down` while an update builds) is covered in the update itself.

## Changes

- `scripts/lib/install-profile.mjs`:
  - The note holds the variant and the installer's container only; the process ID, `processRuns` and `settleBeforeRemoval` are gone. A note that still holds a `pid` field is read as any other.
  - `notePending` returns what it noted (the variant and the container's ID and `StartedAt`), or null when it notes nothing, so that the update keeps it in memory.
  - `settleFailedStart` (new) settles after a failed start. While the update's note is there, it does as `settlePending` does. When the note is gone, a `down` or `destroy` that ran meanwhile settled it, perhaps before the installer started. The update then asks Docker for the installer's container itself and tells from the container that it noted whether the installer started with its variant since. When it did, the variant is kept; when it did not, the earlier one stays. When the container is gone too, or Docker cannot say, the warning says that this cannot be told, that the installer may have installed the variant already, what the preview keeps, and the flag to give when that is the earlier variant. No note is written again, as a container that is gone can never answer it.
  - `settlePending` takes `when: 'removal'` for `down`, `destroy` and `reset`. Its messages then speak of "an update that did not settle its note", say "had not started the installer" instead of "stopped before", and add that an update that still runs settles what its installer starts from there itself.
- `scripts/stack.mjs`:
  - `up` keeps the note that `notePending` returns and settles a failed start through `settleFailedStart`.
  - `settleBeforeDown` (used by `down`, and through `downWithVolumes` by `destroy` and `reset`) settles at once with `when: 'removal'`.
  - Kept from the second round: `destroy` and `reset` settle before they remove anything, and the messages with the update's own `--profile`.
- `scripts/lib/install-profile.test.mjs`: `notePending` returns its note, which holds no process ID; `settlePending` with `when: 'removal'`, also for a note with a `pid` field; `settleFailedStart` with its note there, nothing noted, and a note settled meanwhile, for each outcome. The settled-meanwhile outcomes are an installer started since, one that did not start, a container gone, Docker that cannot say, and a removal that kept the variant already.
- `scripts/lib/stack-command.test.mjs` (the reviewer's probes as command tests):
  - A `down` while the update starts the stack, before its installer starts, with and without an installer container before: the `down` settles at once and removes the container; the update keeps `demo`; the next plain update installs `demo`.
  - A `down` after the installer started, both ways: the `down` keeps `demo`; the update says that it cannot tell, as the container is gone, and that the preview keeps `demo`; two plain updates install `demo`.
  - A `down` after which the start fails before the installer's container is made again: the update says that it cannot tell, and names `-- --profile demo`.
  - A `destroy` while the update starts: it settles at once, and the update keeps `demo`.
  - An interrupted update whose note names a running process, settled by `down` and by `reset`, both ways: `demo` is kept and installed.
  - The case "leaves the note to an update that still runs" is replaced by the first of these.
- `docs/testing.md`, "Install variants": the note holds no process. `down` and `destroy` may settle the note of an update that still runs; that update keeps what it noted in memory, keeps the variant when its installer started after the note, and says what it cannot tell when the container is gone.
- `docs/commit-summaries/commit-summary-401-review-fixes-2.md`: its first limitation said that the next update settles a note that `down` left for a process ID that another process took; it could not, once `down` had removed the container (correctness-3). Corrected there.

## The findings

- correctness-1 (a `down` after the installer started leaves the note and removes the container): fixed; `down` settles at once, so it keeps `demo` in that case, and the update says that it cannot tell and what is kept.
- correctness-2 (`destroy` and `reset` warn that the note stays, then remove it): fixed by removing the guard and its warning; they settle at once.
- correctness-3 (a process ID of another process keeps the note while the container goes): fixed by removing the process ID; a note with a leftover `pid` field is settled like any other.
- security-tests-1 (no test of `processRuns`): resolved by the removal of `processRuns`; the new behaviour has the tests above.
- **Chosen:** the update keeps its note in memory and, when the note is gone after its start failed, asks Docker itself. A `down` during an update keeps no stack lock waiting, and the update has the container that it noted before its start, which tells a start since. **Not chosen:** the process ID (the second round), for the three findings above. **Not chosen:** writing the note again when it cannot tell: after a removal the container is gone, and the note would stop every plain update for good.

## Validation

- Targeted: `pnpm exec vitest run scripts/lib/install-profile.test.mjs scripts/lib/stack-command.test.mjs` passes, 122 tests (the stand-in for Docker only; no Docker is reached).
- Mutations, each failing tests of those two files: the update ignoring a note settled meanwhile, settling only through its own note (9); a removal that leaves a note holding a `pid` field (3); a container that is gone counted as not started after a note settled meanwhile (1).
- `pnpm typecheck:scripts`, ESLint, Prettier, and `pnpm docs:check` pass on the changed files; `pnpm check` passes on this tree.
- No stack was started and no smoke run was done: the change is in the stack script and its documents, tested with the stand-in for Docker; no preview was updated. No HealthyData commit was used.

## Known limitations and follow-up

- A `down` that removes the installer's container after the installer started, while the update still runs, leaves that update unable to tell. The `down` itself has settled the note by then and kept the variant, so nothing is lost; the update says what the preview keeps.
- A `down` before the installer started, followed by a start that fails before the installer's container is made again, also cannot be told: the update says so and names the flag, and the preview keeps the earlier variant.
- A `down` during an update that is then interrupted leaves no note and runs no settling in the update: the preview keeps what the `down` settled. The installer may have started after that `down`; give the update's `--profile` again.
