# Commit summary: the second round of review fixes of the kept variant of a failed preview update (#401)

## Scope

The fixes of the second round of the agent's own review of the pull request for issue [#401](https://github.com/SynArch-NL/WebArchi/issues/401), on the note that an update of the preview with `--profile` writes before it starts and settles after. After the refutation, all six candidates held (six P3); none was refuted. Two are behaviour: `reset` and `destroy` forgot a note that an interrupted update left without settling it, so the variant that a reset installed depended on whether that update had failed or had been interrupted; and a `down`, which takes no stack lock, could settle the note of an update that was still building, which then kept nothing when its installer started after all. Two are documents, one is a message, and one is two missing command tests.

## Changes

- `scripts/lib/install-profile.mjs`:
  - `notePending` also notes the update's process ID (`pid`); a note without one counts as one whose update no longer runs.
  - `settleBeforeRemoval` (new) settles a note before `down`, `destroy`, or `reset` removes the installer's container, unless the update that wrote it still runs (`process.kill(pid, 0)`; a process of another user counts as running). It then leaves the note and warns that the update settles it itself, which it does from the installer's container when its start ends.
  - `settlePending` takes `asked`, the profile that the action which settles an earlier note names itself; `settleEarlierPending` passes the update's `--profile`. Its messages then say that the update goes on with that profile, instead of telling the user to give the flag again or what a plain update would do.
  - The message for a note that cannot be settled says that a plain update stops until Docker can say, or for good when the container is gone.
- `scripts/stack.mjs`:
  - `down`, and `destroy` and `reset` through `downWithVolumes`, settle the note through `settleBeforeRemoval` before Compose removes anything. `downWithVolumes` then forgets a note that stayed unsettled, as before.
  - The comments that said `down` and `destroy` read no file now name the note and the kept variant.
- `scripts/lib/stack-secrets.mjs` and `scripts/lib/secret-file.mjs`: the comments say that the `halt` kind reads no file, and that the preview's `down` and `destroy` read the note and the kept variant apart from it.
- `scripts/lib/stack-command.test.mjs`:
  - The stand-in for Docker runs a shell script `nested-down` at the start of the whole stack, as a `down` while the update runs.
  - New cases:
    - a start that succeeded leaves no note, and the next update finds no earlier one;
    - a reset after an update whose installer started with `demo` installs `demo`, both when the update was interrupted and when it failed;
    - `destroy` keeps `demo` after such an interrupted update;
    - a reset goes on past a note that it cannot settle (Docker cannot say), as it forgets the note with the volumes, and chooses the kept variant;
    - a `down` while the update runs leaves the note, and the update, whose installer then starts with `demo` and whose start fails, keeps `demo`;
    - an update with `--profile demo` that settles an earlier interrupted one says that it goes on with `demo`, not that the flag must be given again.
  - The case for damaged files of `stop`, `down` and `destroy` adds a kept variant and a note that do not parse; it is renamed from "reads no file of the stack" to "reads no secret, setting or state".
  - The interrupted update's note holds its process ID.
- `scripts/lib/install-profile.test.mjs`: the note holds `pid`; `settlePending` with `asked`, for each outcome; `settleBeforeRemoval` with a running and an ended update, a note without a process ID, one of the process itself, and another stack.
- `docs/testing.md`:
  - "Install variants" is three paragraphs. The note and how an update settles it. The next update, `down`, `destroy`, and `reset` settle a note left unsettled, and `down` and `destroy` leave it to an update that still runs. The two cases in which a plain update stops: until Docker answers, or for good when the noted container is gone (after a `down` that could not ask Docker, or a removal by hand); the way out is `--profile`, or `destroy` or `reset`.
  - "What `.cache/` holds" says that `destroy` and `reset` settle the note before they remove it, and that the preview's `down` and `destroy` read only the kept variant and its note.
- `infra/docker/README.md` ("A lost file of a stack"), ADR-0018 (the choice on `stop`, `down`, and `destroy`), and the row "The generated files of a stack" in `docs/adr/README.md` name that exception, which never stops these actions.
- `docs/commit-summaries/commit-summary-401-review-fixes.md`: its limitation named a removal by hand as the only way a noted container goes before it is settled; a `down` whose settling could not ask Docker does so too. Corrected there (docs-rules-1).

## The findings

- correctness-1 (`reset` and `destroy` forget a note without settling it): fixed; `downWithVolumes` settles before it removes anything, so a reset installs `demo` after an interrupted update whose installer started with it, as after a failed one.
- correctness-2 (a `down` during an update settles that update's note as not started): fixed; the note names the update's process, and a removal leaves the note to an update that still runs. **Chosen:** the process ID in the note: it holds whether or not a stack lock is configured, also for `destroy`, and the stand-in can test the interleaving. **Not chosen:** asking whether the stack lock is held: its holder may be any session (a smoke run, for example), not the update that wrote the note, and where no lock is configured there is nothing to ask. **Not chosen:** `down` never settles: an interrupted update's note then waits for the next update, and its container is gone by then, so every plain update stops.
- docs-rules-1 ("until Docker can" also when the container is gone): fixed; the documents and the message name both cases and the way out of each, and the first round's summary is corrected.
- docs-rules-2 (`down` "reads no file under `.cache/`"): fixed in `infra/docker/README.md`, ADR-0018, the ADR index row, `docs/testing.md`, and the comments of `scripts/stack.mjs`, `scripts/lib/stack-secrets.mjs` and `scripts/lib/secret-file.mjs`.
- docs-rules-3 (the message asks for the flag that the update gives): fixed; the message names the update's own profile.
- security-tests-1 (no test fails without the forgetting after a successful start, or without the reset's): fixed; both cases above fail without them.

## Validation

- Targeted: `pnpm exec vitest run scripts/lib/install-profile.test.mjs scripts/lib/stack-command.test.mjs scripts/lib/stack-secrets.test.mjs` passes, 210 tests (the stand-in for Docker only; no Docker is reached).
- Mutations, each failing tests of `install-profile.test.mjs` and `stack-command.test.mjs` (111): no settling in `downWithVolumes` (3), no forgetting there (2), no forgetting after a successful start (1), no guard for a running update (2), every update counted as running (4), `settleEarlierPending` without `asked` (1), `down` settling without the guard (1).
- `pnpm typecheck:scripts`, ESLint, Prettier, and `pnpm docs:check` pass on the changed files; `pnpm check` passes on this tree.
- No stack was started and no smoke run was done: the change is in the stack script and its documents, tested with the stand-in for Docker; no preview was updated. No HealthyData commit was used.

## Known limitations and follow-up

- An update is told by its process ID: when another process took that ID after the update ended, `down` and `destroy` leave the note, and remove the installer's container, so the next update cannot settle it (corrected by the third round of review fixes, `docs/commit-summaries/commit-summary-401-review-fixes-3.md`, which removes the process ID: this line first said that the next update settles it).
- A `down` during an update makes that update's start fail; when the installer's container noted before is gone and no new one started, the update cannot tell, the note stays, and a plain update stops until `--profile` names the variant.
