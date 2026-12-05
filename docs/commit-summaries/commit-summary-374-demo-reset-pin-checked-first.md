# Commit summary: the demo's reset finds a wrong pin of the CA's root before it removes anything, also when the CA does not run (#374)

## Scope

Issue #374, found by the second review of pull request #364 (#321), in the milestone "Quality review 2026-12". The demo's reset keeps the CA's volume and removes OneDB's. Since #321 it refused, before it removed anything, a pin of the CA's root (`.cache/demo-ca-fingerprint`) that names another root than the CA serves, but only when the CA ran at the moment of the reset. With the CA stopped, the start after the removal found the wrong pin, and the demo stayed down without its data until the pin was corrected.

The branch is `fix/374-demo-reset-pin-checked-first` from `main` at `28b2faa`.

## The finding, reproduced

A test at the command's level (`scripts/lib/stack-command.test.mjs`, with the stand-in for Docker): a demo with its volumes, a pin of another root, and a CA that does not run. On `main` the reset passed the check and went on to the checkout and the build; with this change it stops before any Compose call, with a message that names the pin.

## Changes

- **`scripts/lib/pki.mjs`:** `keptPinProblem` says why the start after the demo's reset would stop at the pin, or nothing. With a pin, it asks the running CA for its root, as before; when the CA does not run, it asks Docker for the CA's volume and reads the root from it with `readRootFromVolume`: a throwaway container without network (`docker run --rm --network none`) that mounts the volume read-only and prints `certs/root_ca.crt`, with the image of the compose files' `ca-fingerprint` (`CA_VOLUME_READER_IMAGE`, `smallstep/step-cli:0.31.0`), which reads the same file from the same volume. It refuses, each time with `The stack has not been changed.`:
  - a root that has another fingerprint than the pin, saying where it was read;
  - a pin over a demo without the CA's volume: the start would make a new CA, whose root the pin cannot name (no container is run then, as mounting the volume would create it);
  - a root that cannot be read, from the running CA or from the volume, with Docker's message.
  Without a pin it asks nothing: a lost pin is `lostPinProblem`'s, and a first start pins its CA's root. A Docker that cannot say whether the volume is there stops the reset, as `inspectVolume` does elsewhere.
- **`scripts/stack.mjs`:** `requirePinOfRunningCa` became `requirePinOfKeptCa`, which hands the running CA's root and the question whether the CA runs to `keptPinProblem`. The reset's order (`scripts/lib/demo-reset.mjs`) is unchanged: the check still comes first.
- **`scripts/lib/demo-reset.mjs`:** the comment of the `check` step says the pin is compared with the CA's root, running or not.
- **Tests.** `scripts/lib/stack-command.test.mjs`: the stand-in for Docker answers `docker run` of a volume that is there with the root of the switch `volume-root.pem`, or fails as `cat` does, and refuses to run a container over a volume that is not there. New cases: a pin of another root than the volume holds while the CA does not run (the acceptance criterion: status 1, the message names the pin, no Compose call, only `ps`, the volume's inspect, and the read-only run); a volume without a readable root; a demo without the CA's volume; and the reset going on with the pinned root, read from the volume of a stopped CA or asked of a running one (the old case "goes on ... with a CA that does not run" now reads the volume). `scripts/lib/pki.test.mjs`: `keptPinProblem` with stand-ins (what it asks of Docker in each case, each message), `readRootFromVolume`'s command and failures, and that the image, the mount and the path equal the `ca-fingerprint` service of every compose file.
- **Documents:** ADR-0018 (the bullet on where the pin is checked, amended with #374 and the reason for reading the volume), `docs/testing.md` ("Demo stack", the reset), and `infra/docker/README.md` ("A lost file of a stack") no longer say that a pin over a stopped CA is found only after the removal.

Comparable places: the preview's reset removes the CA's volume with its pin (`downWithVolumes`, `forgetCa`) and starts a new CA, so its start pins whatever the new CA serves and cannot stop at an old pin; it needs no such check. `up` and `update` remove nothing before the CA starts and compare the pin then. Production has no reset. No other action removes something before a start.

## Choices

- **Read the root from the CA's volume when the CA does not run**, as the issue offers. Starting the CA alone in the check would change the stack in a step that writes nothing, on a CA image that is not yet built from the vetted checkout; refusing the reset while the CA does not run would make the operator start the demo first. The container takes the image of `ca-fingerprint`, which the host has already, and a test keeps it in step with the compose files.
- **A pin over a demo without the CA's volume is refused too**: the start after the removal would make a new CA and stop at the pin, the same defect. The way out it names is the one of ADR-0018 for a CA replaced deliberately: the update names the new root's fingerprint, which is written into the file by hand.

## Validation

- `pnpm exec vitest run scripts/lib/`: 47 files, 933 tests pass. Mutation: with `scripts/stack.mjs` of `main` (the pin compared only with a running CA), the three new refusals of `stack-command.test.mjs` fail and so does the case that the reset goes on with the root read from the volume (4 failures).
- `pnpm typecheck`: passes; the new code in `scripts/lib/pki.mjs` has no type errors (the file stays on `scripts/typecheck-pending.json` for its older functions).
- `pnpm check`: see the pull request.
- No stack was started: the change touches the demo's reset only, which is tested with the stand-in for Docker and is never run against a real stack here. No HealthyData commit was used.

## Known limitations and follow-up

- Reading the volume needs the image `smallstep/step-cli:0.31.0` on the host, or a pull; without it the reset refuses before it removes anything and names Docker's message. `pnpm stack:demo:update` then compares the pin once the CA runs.
- The check is a snapshot: a CA volume replaced between the check and the start is still found by the start only.
