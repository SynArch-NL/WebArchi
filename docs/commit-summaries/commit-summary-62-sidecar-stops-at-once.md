# Commit summary: the ACME sidecar stops at once, also while it starts to wait

Refs #62.

## Scope

The ACME sidecar of the preview's web waits in the background, with `sleep`, for the next attempt or the next renewal, and a stop signal ends that sleeper. A signal that came between the start of the sleeper and the note of its process ID found no sleeper to end: the sidecar then waited until it ended by itself, up to a day, so that a stop of the stack hung until the runtime killed the container. The same moment made the sidecar's test "retries a failed first certificate after the delay, in the same process" run into its timeout of 30 s in the CI run of pull request #553, which does not touch the sidecar: the test stops the sidecar as soon as it is ready, which is right before it starts to wait.

## Main changes

- `infra/docker/pki/acme-issue-and-renew.sh`: one function, `pause`, holds both waits. While it starts the sleeper, a stop signal is only noted; once the process ID is known, the note is acted on. The stop ends the sleeper with `SIGKILL`: a sleeper that has only just been forked still has the shell's own signal handler, and would lose a `SIGTERM`.
- `scripts/lib/acme-sidecar.test.mjs`: a test for each of the two waits runs a copy of the script that sends the signal to itself exactly there, so the moment is hit every time. The check that no sleeper is left behind is a function that three tests share.

## Archi

Nothing ported.

## Validation

- The two new tests fail against the script of `main`, both by the timeout of 30 s that the CI run showed, and pass with the change; the file passed in four runs in a row.
- By hand, with the same signal and with 40 stops at other moments: the changed script stopped at once under `dash`, under `busybox sh`, and under `/bin/sh` of the sidecar's image; the script of `main` hung under all three.
- `pnpm check`: all passed, with 5,838 unit tests (2 skipped) and 32 performance tests.
- No stack was run, so no Trilibre commit was tested with; Trilibre `main` was at `0c7ab0c`. The smoke stack has no ACME sidecar; the CI run of the pull request runs the smoke suite.

## Known limitations and follow-up

- The comparable place that #62 names, the certificate sidecar's `infra/docker/pki/issue-and-renew.sh`, is a copy of Trilibre's script and has to equal it, so it is not changed here. There the sleeper sleeps 60 s, and a signal in the same moment makes the stop wait for the rest of it. The fix belongs in Trilibre, and #62 stays open for it.
- A stop signal that comes while lego runs is still handled when lego ends, as before.
