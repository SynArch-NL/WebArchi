# Commit summary: an interrupted session removes its smoke stack itself (#369)

The issue asks for a run that interrupts a real session. That run showed that the EXIT trap of the session's bash does not hold: with a `SIGTERM` to every process group of the session, as a tool or a supervisor sends that stops a job by its tree, the trap never ran. The smoke stack stayed, 18 containers and 10 volumes, the lock was free, and the next session in line would have found its ports in use. Pnpm passes a signal on that its script got already, and bash ends at a second one before its trap is done, or before it begins. Of 12 such `SIGTERM`s with a stand-in for the teardown, 3 did it, 3 cut it off, and 6 never began it.

## Scope

What an interrupted session does with the smoke stack that it started. How the lock is taken and checked does not change, and neither does the way a session is written: the trap stays right for a normal end and for a failure.

## Main changes

- `scripts/lib/stack-session.mjs`: once an interrupted session has no process left, its holder runs `stack.mjs test down` itself, under its own lock, when the session started the smoke stack. It does so whatever the trap did: a start that is slow to stop can still make containers after the trap is done, and a removal of nothing changes nothing. A removal that is cut off or fails is tried again, three times in all; then the session says which command removes the stack.
- That removal runs in a process group of its own, which a further signal to the session does not reach, and holds the lock's descriptor as well, so the lock stays held over it also when the holder is killed meanwhile.
- `scripts/stack.mjs test up` tells the session that it starts the smoke stack, before anything of it starts, with a file whose name the holder hands on in `STACK_SESSION_SMOKE_NOTE` (`noteSmokeStart` in `scripts/lib/stack-lock.mjs`). A session that starts none, such as an update of the preview, removes none.
- The holder no longer writes with `console.error`, which ended it at its second message to a terminal that had been closed.
- `docs/testing.md` ("CI") says this in two items instead of five: the rules on a second and a third interruption, on what still frees the lock while a removal runs, and on what to do after a teardown that hung are gone. The message each minute no longer names a command to run afterwards. `docs/adr/README.md` has the decision's row in its new form.

## Choices

- **After every interruption, not only when the trap failed.** The note says that the session started the stack, not that it still stands, so `test down` has nothing to keep up to date, and the slow start above needs no rule of its own. It costs one removal of nothing, about a second, when the trap was done.
- **A note under a random name in the temporary folder,** not a file in `.cache/` that names the holder's process: the note of a session that was killed then means nothing to a later one, also when that one gets its process ID, and a stack started from another checkout counts too.
- **The removal's output is dropped.** Nobody may read it any more, and a write to a closed pipe would end the removal. When it fails, the command that the session names shows why.

## Tests

In `scripts/lib/stack-command.test.mjs`, with the stand-in for Docker, a lock in a temporary folder, and the next session waiting in line; each checks that the removal was done before the next session started:

- each of the three signals to every process group of a session through pnpm: without a trap exactly one removal, with the trap whatever became of it;
- each of the three during the teardown, which it cuts off;
- a terminal that is closed; a start that goes on after the trap is done; two further signals, each of which cuts the holder's own removal off; a removal that fails three times; the whole process group killed during the removal; and a session that updates the preview while a stack of an earlier session stands, which it leaves.

The tests of the lock no longer build a shell command from absolute paths where the code scanning reported it: the one with a relative folder starts its session as the others of its file do.

Sixteen mutations each fail at least one test, among them: no removal by the holder, removal after a normal end as well, removal without a note, the note written after the start or for every stack, no wait for the processes that are left, fewer attempts, the removal in the session's process group or without the descriptor, and `console.error`. The new tests passed in 32 of 32 repetitions, three or four at a time on a loaded machine.

## Validation

- `pnpm check`: 9,072 unit and component tests passed (2 skipped), and the 32 of the performance suite, with `origin/main` at `ee094f5` merged in. After it only how one test of `scripts/lib/stack-lock.test.mjs` starts its session changed; that file's 54 tests, the lint, and the types of the scripts passed again.
- Trials with the stand-in for Docker and a lock in a temporary folder, with a trap: 54 sessions through pnpm without a terminal, interrupted once or twice by each signal; 12 by Ctrl-C and 30 by the closing of the terminal. In all of them the last removal was done before the next session started.
- Real sessions of the smoke stack, 18 containers and 10 volumes each, Trilibre at `fd524bf` (`origin/main`), with a signal to every process group while a next run waited in line for the lock. `SIGTERM`: the trap removed the stack, the session looked after it, and the next run had the lock 6 seconds after the signal. `SIGHUP`: the trap never began, the session removed the stack itself, and the next run had the lock after 8 seconds. `SIGINT` twice, 4 seconds apart: the trap and the session, as at `SIGTERM`, and the next run had the lock within a second of the second signal. No container and no volume was left. The next run after the first two was a smoke job of CI, which started its own smoke stack and passed.
- Not run: the smoke suite and the GUI suite, which the pull request's CI runs.

## Known limitations

- `SIGKILL` to the holder before its removal began leaves the stack standing and frees the lock. A third signal to pnpm (12.30.1) without a terminal has the same effect. `pnpm stack:session pnpm stack:test:down` then removes the stack.
- Where `STACK_LOCK_DIR` is `none` there is no holder, so there an interruption still depends on the trap.
- The two earlier summaries of this issue describe what their own commits did; what they say about an interruption that leaves the stack standing no longer holds.
