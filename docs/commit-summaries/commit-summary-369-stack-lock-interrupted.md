# Commit summary: an interrupted session takes its stack down under the stack lock (#369)

An interrupted session freed the stack lock at once, while its teardown still ran, and a process that outlived its session went on passing the lock's check. Now a session holds the lock until its command and the teardown in its EXIT trap have ended, the check asks for a holder that is alive, and `down`, `destroy`, and the sync of Trilibre's clone by itself need the lock too. The owner chose this (option 2 of the issue) on 2026-12-29.

## Scope

How this repository's stack lock is taken, held, and checked. The lock file, `flock` on it, `STACK_LOCK_DIR`, and the way a session is written stay as they were, so a session of this version and one of an earlier version still exclude each other. The workflow of CI is not changed.

## Main changes

- `scripts/stack-lock.sh` takes the lock on its own descriptor 9 and, for a session, becomes the holder `scripts/stack-session.mjs`, instead of `flock -o`. A CI step hands on its holder's process ID beside the lock's name. A nested session goes by the holder too, so a process that outlived its session takes the lock anew.
- `scripts/lib/stack-session.mjs` (new) runs the session's command without the descriptor and ends with its exit code. `SIGINT`, `SIGTERM`, `SIGHUP`, and `SIGQUIT` do not end it: it says that the lock stays held, again every minute, until the command has ended.
- `scripts/lib/stack-lock.mjs`: the check passes only while the process that `STACK_LOCK_PID` names has the lock file open as its descriptor 9 (Linux's `/proc`), so an ID that another process got does not pass. `requireStackLockWhereSet` is the exemption of the hosted stacks, whose host has no lock.
- `scripts/stack.mjs` asks for the lock for `down` and `destroy`, `scripts/healthydata-sync.mjs` where `STACK_LOCK_DIR` is set.
- `docs/testing.md` ("CI") says what stops outside a session, what an interruption does, and what still leaves a stack standing. `AGENTS.md`, `README.md`, `docs/development-agreements.md`, `infra/docker/README.md`, and the preview's compose file show `down`, `destroy`, and the sync in a session. `docs/adr/README.md` has the decision. The long paragraph on a local session became a list, so `scripts/paragraph-lengths.json` and the total that its test pins count one less.
- The comments that said that `down` and `destroy` take no lock (`scripts/lib/install-profile.mjs`) now say when they can still meet an update that runs.

## Choices

- **A Node process as the holder,** not bash: bash handles a signal only after its foreground command has ended, so it could not say a word while a teardown hangs, and a command in bash's background ignores Ctrl-C.
- **A teardown that hangs is not cut off.** What it removes could go on after the lock is free and hit the stack of the run that got the lock next. The session says every minute what it waits for and how to end it.
- **A signal is not passed on** to the command, which gets it with its process group: bash ends at a second `SIGTERM` or `SIGHUP` before its EXIT trap is done.
- **A session begun by an earlier version** names no holder, so the check refuses what needs the lock in it.

## Tests

Every lock is a file in a temporary folder.

- `scripts/lib/stack-lock.test.mjs`: an interruption by each signal to the group, of the script and through `pnpm stack:session`; a signal to the holder alone; a caller that ended, with nobody left to read; a teardown that hangs; this version and the earlier one, each waiting for the other; a process that outlived its session; the holder of a CI step.
- `scripts/lib/stack-command.test.mjs`: each action refused outside a session before Docker is asked anything; the sync with and without `STACK_LOCK_DIR`; a session that each of the three signals interrupts and whose trap runs the real `stack.mjs test down`, against the stand-in for Docker. The test of the script's text is gone.

Seventeen mutations each fail at least one test, among them: the signals ending the holder, `flock -o` as the holder, the check by the name alone or by a live process alone, `down` and `destroy` without the check, the sync without its check or without its exemption, the command inheriting the lock, and the signal passed on.

## Validation

- `pnpm check` passes: 8,875 unit and component tests (2 skipped) and the 32 of the performance suite. After it only a comment of `scripts/lib/stack-session.mjs` changed.
- A session around the smoke suite, with the script and the check of this commit: 174 of 174 steps passed on a fresh smoke stack, Trilibre at `fd524bf` (`origin/main`), and the EXIT trap removed the stack and its volumes under the lock.
- Interruptions by hand, with a lock in a temporary folder and a teardown of 4 to 12 seconds: through `pnpm stack:session` without a terminal, and as a job of an interactive shell on one (Ctrl-C and the three signals to the group). Each time the teardown ran to its end, the lock was held until then and free afterwards. The version before freed the lock while the teardown ran.
- Not run: an interruption of a session with real containers; the teardown of the interrupted sessions above was a stand-in, or the real `stack.mjs test down` against the stand-in for Docker. The GUI suite was not run either, as no GUI flow is touched; the pull request's CI runs it, and with it the lock's CI step.

## Known limitations and follow-up

- An interruption during the teardown can cut it off, a terminal window that is closed can send `SIGHUP` more than once, and `SIGKILL` cannot be caught: each may leave the stack standing, as before. In this commit each also frees the lock, with what the teardown started perhaps still running; `commit-summary-369-review-fixes.md` changes that for all but `SIGKILL`.
- A checkout that moves to this version while a session of the earlier version runs in it refuses that session's teardown. `pnpm stack:session pnpm stack:test:down` then removes the stack.
- An interrupted session of an earlier version still frees the lock before its teardown is done.
