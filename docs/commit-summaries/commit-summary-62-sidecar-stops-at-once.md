# Commit summary: the ACME sidecar stops at once, also while it starts to wait

Refs #62.

## Scope

The ACME sidecar of the preview's web waits in the background, with `sleep`, for the next attempt or the next renewal, and a stop signal ends that sleeper. A signal that came between the start of the sleeper and the note of its process ID found no sleeper to end: the sidecar then waited until it ended by itself, up to a day, so that a stop of the stack hung until the runtime killed the container. A stop hung now and then with the process ID known, too: a sleeper that has only just been forked still has the shell's own signal handler, and lost the `SIGTERM` that was to end it. The same moment made the sidecar's test "retries a failed first certificate after the delay, in the same process" run into its timeout of 30 s in the CI run of pull request #553, which does not touch the sidecar: the test stops the sidecar as soon as it is ready, which is right before it starts to wait.

## Main changes

- `infra/docker/pki/acme-issue-and-renew.sh`: one function, `pause`, holds both waits. While it starts the sleeper, a stop signal is only noted; once the process ID is known, the note is acted on. The stop ends the sleeper with `SIGKILL`, which it cannot lose.
- `scripts/lib/acme-sidecar.test.mjs`: a test for each of the two waits runs a copy of the script that sends the signal to itself exactly there, so the moment is hit every time. The check that no sleeper is left behind is a function that three tests share.

## Archi

Nothing ported.

## Validation

- The two new tests fail against the script of `main`, both by the timeout of 30 s that the CI run showed, and pass with the change; the file passed in four runs in a row.
- By hand, with a copy of the script that sends the signal to itself between the start of the sleeper and the note of its ID: the changed script stopped at once under `dash`, under `busybox sh`, and under `/bin/sh` of the sidecar's image; the script of `main` hung under all three.
- By hand, 300 stops under `dash` and 300 under `busybox sh`, each a `SIGTERM` 0 to 6 ms (in steps of 0.2 ms) after the marker file `acme.installed` appears, with a stand-in for lego that succeeds at once: every stop of the changed script ended within 16 ms, against the second that #62 asks for. The script of `main` hung in 5 of its 300 stops under `dash`, and in none of the 300 under `busybox sh`.
- `pnpm check`: all passed, with 5,838 unit tests (2 skipped) and 32 performance tests.
- No stack was run, so no Trilibre commit was tested with; Trilibre `main` was at `0c7ab0c`. The smoke stack has no ACME sidecar; the CI run of the pull request runs the smoke suite.

## Known limitations and follow-up

- The comparable place that #62 names, the certificate sidecar's `infra/docker/pki/issue-and-renew.sh`, is a copy of Trilibre's script and has to equal it, so it is not changed here. There the sleeper sleeps 60 s, and a stop hangs for the rest of that in both cases above: with a signal before the ID is noted, and with a `SIGTERM` that the sleeper loses. The fix belongs in Trilibre and needs both parts; #62 stays open for it.
- A stop signal that comes while lego runs is still handled only when lego ends, which may take ten minutes, so that the runtime kills the container first. That was so before, and is #556.
