# Commit summary: the certificate sidecar stops at once, as Trilibre's does

Closes #62. The ACME sidecar was fixed in pull request #554; this is the other place that the issue names.

## Scope

`infra/docker/pki/issue-and-renew.sh` is a copy of Trilibre's `scripts/pki/issue-and-renew.sh`, byte for byte. Trilibre fixed its stop on 2026-12-28 (its issue #331, a request from here, and its pull request #344). Every start of a stack compares the copies with the Trilibre commit that it is about to build, and refuses one that differs. So since that merge no stack starts, nor does the smoke suite of any pull request, until the script is copied here.

## Main changes

- `infra/docker/pki/issue-and-renew.sh`, copied from Trilibre `main` at `9b2580c`. A stop signal that comes while a child starts is noted, and acted on once its process ID is known. The sleeper is ended with `SIGKILL`, which it cannot lose, and the renewal daemon gets `SIGTERM` until it has ended. The handler is set before the daemon starts, and before the marker that makes the sidecar healthy.
- `infra/docker/README.md` names the version of the copy, and says how the sidecar stops.

The other six copies equal Trilibre's files. The rest of what Trilibre changed since `4dbfd38` is documentation, tests, and its code owners; its contract is the same.

## Archi

Nothing ported.

## Validation

- The seven copies equal the files of Trilibre `main` at `9b2580c`.
- The smoke suite passes with Trilibre `main` at `9b2580c`: 174 of 174 steps, on a stack that starts again with this copy.
- On that stack, each of the eight certificate sidecars was started again and stopped as soon as it was healthy: every stop took 249 to 323 ms, with exit code 0, against the second that the issue asks for.
- The script with a stand-in for `step`, 120 stops at a random moment under `dash` and 120 under BusyBox's shell: all ended with exit code 0, at most 121 ms later, and left no process. The script as it was hung once in 120 under each of the two. Trilibre holds each of the moments with a test of its own (`tests/certificate-sidecar.spec.ts` there).
- The tests of `scripts/lib` (1,346 passed, 2 skipped), formatting, and `pnpm docs:check`.
- Not run: the rest of `pnpm check` and the GUI suite, which CI runs; the renewal of a certificate, which takes a day.

## Known limitations and follow-up

- A sidecar that is renewing while it is stopped finishes that first. When the CA takes the connection and does not answer, that lasts until the container's runtime ends it.
- A stop signal before the first certificate is issued is not handled, as Trilibre's note says.
- The stop of the ACME sidecar while lego runs is #556.
