# Commit summary: the review fixes of the undo kept when busy (#487)

## Scope

The fixes of the agent's own review of pull request #491 (issue #487), on branch `fix/487-undo-kept-when-busy`. The review kept two findings after the refutation (one P2, one P3); both are fixed here. None is left open.

## Findings and changes

- **A timeout could keep a command on top of the history for good (P2).** `FileReadTimeout` and `ValidationTimeout` can meet the same request at every try: ADR-0010 records the undo of an import into a model far above its capacity budget as refused with `FileReadTimeout`, and HealthyData answers a validation beyond its limit as not retryable. The command then stayed on top, and the edits under it were out of reach, which is worse than before #487. Now a timeout passes once:
  - `packages/editing/src/command-stack.ts`: `KeepsStep` answers `keep`, `once`, or `drop` instead of a boolean. A command refused with a `once` refusal is put back marked `retried`; refused with one again at its next try, it leaves the history with the message of every other refusal. A command that succeeds is pushed anew, so its next step has its own try.
  - `packages/editing/src/view-reads.ts`: `PASSING_ONCE_CODES` (`LayoutTimeout`, `FileReadTimeout`, `ValidationTimeout`) beside `PASSING_CODES`, and `historyKeeps(error)`, which replaces `refusalPasses`: `keep` for the busy codes, `MetamodelUnavailable`, and `WritesDisabled`, `once` for the timeouts, `drop` for the rest.
  - `apps/web/src/editing/EditingContext.tsx`: the stack of the open model takes `historyKeeps`.
  - ADR-0014, "Undo by inverse operations": the rule with the timeouts, and the options not chosen (a timeout passing every time, a timeout not passing at all). ADR-0010: the known limit of the `FileReadTimeout` undo says that the web keeps the step for one more try and then lets it leave the history.
- **The notice of a kept step said "try again" after every reason (P3).** After `WritesDisabled` a retry cannot help before the administrator acts, and the reason of `ValidationTimeout` says "try again later" already. The notice now fits the reason, through the text catalogue (`packages/texts/src/en.ts`): a busy process keeps "It stays in the undo history; try again." (`editing.undoKept`, `editing.redoKept`); a timeout says "It stays in the undo history for one more try." (`editing.undoKeptOnce`, `editing.redoKeptOnce`); `WritesDisabled` says "It stays in the undo history until the storage takes changes again." (`editing.undoKeptDisabled`, `editing.redoKeptDisabled`). `WritesDisabled` still passes: every edit fails alike while the storage takes no changes, so the kept command locks nothing that works, and it can be undone once the administrator has acted (ADR-0014, "Not chosen").

The first summary, `commit-summary-487-undo-kept-when-busy.md`, named as a known limitation that a command whose inverse keeps meeting `FileReadTimeout` stays on top for good. That no longer holds for the timeouts; its statement is corrected there, with a pointer to this summary.

## Tests

- `packages/editing/test/command-stack.test.ts`: a new test keeps an undo refused with a `once` refusal for one more try, lets the redo after a successful undo have its own try, and takes the command off when the refusal repeats, after which the edit under it is undone. The existing test of a kept step uses `keep`.
- `packages/editing/test/view-reads.test.ts`: `historyKeeps` answers `keep`, `once`, or `drop` for every passing code, the timeouts, and the codes and errors that do not pass.
- `apps/app-api/test/refusal-codes.test.ts`: the codes with `503` that end in `Timeout` are exactly the ones that pass once.
- `apps/web/test/touchEdits.test.tsx`: an undo refused with `ValidationTimeout` is kept with "for one more try", and refused with it again it leaves the history ("so it has left the undo history"), leaving "Nothing to undo"; an undo refused with `WritesDisabled` is kept with "until the storage takes changes again" and without "try again".
- `apps/web/test/editing.test.tsx`: the redo refused with `FileReadTimeout` now says "for one more try".
- Mutations: with a `once` refusal kept every time, the new test of the stack and the touch shell's test of the repeated timeout fail; without the separate notice of `WritesDisabled`, its touch shell test fails.

## Validation

- Targeted: the tests of `packages/editing` (command stack and view reads), `apps/app-api/test/refusal-codes.test.ts`, and `apps/web/test/editing.test.tsx` with `apps/web/test/touchEdits.test.tsx` passed.
- `pnpm check` passed after the last change to code: 5,652 unit tests passed and 2 skipped, and the scripts' 32 tests passed.
- No smoke run in this round: the smoke suite runs in the pull request's CI. The branch's earlier smoke run used HealthyData `7befee5`.

## Known limitations and follow-up work

- A command whose inverse meets a busy process at every try, or storage that takes no changes for good, still stays on top until it succeeds; both clear without the request changing, so that is accepted.
- The stack does not retry by itself; the user does, as the message says.
