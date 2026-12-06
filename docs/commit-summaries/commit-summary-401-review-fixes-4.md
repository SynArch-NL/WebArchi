# Commit summary: the fourth round of review fixes of the kept variant of a failed preview update (#401)

## Scope

The fixes of the fourth round of the agent's own review of the pull request for issue [#401](https://github.com/SynArch-NL/WebArchi/issues/401). After the refutation, two candidates held (two P2); none was refuted. Both concern a `down` that settles the note of an update that still runs, before its installer started, and then forgets the note:

- correctness-1: when that update is then interrupted after its installer started with `demo`, nothing is left to settle. The next plain update installs `empty` and removes the demo model. The `down` had said that the update that still runs settles what its installer starts, which an interrupted update does not.
- correctness-2: when the installer's container that started with `demo` is removed before the update's start fails (a second `down`), the update cannot tell and keeps the earlier `empty` with no note left. The next plain update removes the demo model, unlike every other case that cannot be told, which keeps the note and stops plain updates.

Neither is a regression against the first round; the second round kept `demo` in the first case.

## Changes

- `scripts/lib/install-profile.mjs`, `settlePending`:
  - A removal without the volumes (`down`) that finds the installer not started writes the note again with no container (`installer: null`) instead of forgetting it. The container it named is the one the `down` is about to remove. An installer that starts with the noted variant after it then counts as started, for the update that still runs or, when that one is interrupted, for the next update or `down`. Such a note can never give `unknown`, as no container noted can be gone, so it never stops a plain update.
  - Its message says so: "The note stays, without the container that this removes: an update that still runs, or the next update when that one is interrupted, keeps demo once an installer starts with it from here".
  - A removal with the volumes (`withVolumes`, new option, for `destroy` and `reset`) forgets the note with the data as before, with the message as before. Every other outcome is unchanged.
- `scripts/stack.mjs`: `settleBeforeDown` takes `withVolumes`, which `downWithVolumes` passes. The comments of the module, `settlePending`, `settleFailedStart` and `settleBeforeDown` say what `down` now leaves.
- `scripts/lib/install-profile.test.mjs`: the removal test expects the note written again without the container and the new message. Such a note settles as not started without a container, as not started with one of another variant, and as started with one that ran with the variant. A removal with the volumes forgets the note and keeps the old message. A second removal leaves a note without a container as it is.
- `scripts/lib/stack-command.test.mjs`, with the stand-in for Docker:
  - The reviewer's two probes as command tests, each with and without an installer container before the update. A `down` before the installer starts, then an interrupted update: the note stays, and the next plain update keeps and installs `demo`. A `down` before and a second `down` after the installer started, then a failed start: the second `down` keeps `demo`, and the next plain update installs it.
  - Three tests now see the update report through its own note: the `down` while the update starts, both ways ("the installer started with the profile demo in this update, so the preview keeps demo"), and the `down` after which the start fails before the installer is made again ("this update stopped before the installer started", instead of "not known").
  - The `destroy` while the update starts also checks that its message keeps the old sentence and not the new one.
- `docs/testing.md`, "Install variants": the paragraph on `down` and `destroy` during an update is its own paragraph now. It says what a `down` that finds the installer not started leaves, and that the update's memory serves for a `down` that finds it started and for `destroy`.

## The findings

- correctness-1 (a `down` during a running update forgets the note, and an interrupted update then leaves a plain update to install `empty`): fixed as above.
- correctness-2 (a container-less failed start after a `down` keeps `empty` with no note): fixed as above. The second `down` settles the note that the first wrote again as started.
- **Chosen:** the reviewer's direction, the note written again with no container: it needs no new state, a later installer that ran with the variant tells the start, and it never stops a plain update. **Not chosen:** writing the note again with the container that the `down` removes, which is gone afterwards and stops every plain update for good (the third round). **Not chosen:** the same for `destroy` and `reset`: they remove the data, so a demo model that an interrupted update installs afterwards holds no edits of before, and a note left by `reset` would only be settled again by its own start.

## Validation

- Targeted: `pnpm exec vitest run scripts/lib/install-profile.test.mjs scripts/lib/stack-command.test.mjs` passes, 126 tests (the stand-in for Docker only; no Docker is reached).
- Without the change to the two scripts (at 26262b7), 8 of these fail: the removal unit test, the two probes both ways, and the three tests whose messages changed.
- Mutation: `destroy` and `reset` settling without `withVolumes` fails the `destroy` test.
- `pnpm docs:check` and Prettier pass on the changed files; `pnpm check` passes on this tree.
- No stack was started and no smoke run was done: the change is in the stack script and its documents, tested with the stand-in for Docker; no preview was updated. No HealthyData commit was used.

## Known limitations and follow-up

- A single `down` whose look at the installer comes before the installer starts and whose removal comes after it still cannot tell that the installer started. The note it wrote without the container then says not started: the update's failed start says that it stopped before the installer started, and the preview keeps the earlier variant. The end state is that of the rounds before; the window is the time between the `down`'s look and its removal.
- A `destroy` during an update that is then interrupted leaves no note: the demo model that the installer may install afterwards is a new one, with no edits, and a plain update under the earlier variant removes it again.
