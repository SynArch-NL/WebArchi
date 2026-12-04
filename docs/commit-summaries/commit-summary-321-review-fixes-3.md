# Commit summary: the third review's fix of the generated secrets (#321)

## Scope

The agent's third review of pull request #364, of the commit of the second round's fixes (`63b46d6`), which made `stop`, `down`, and `destroy` read no file and hand Compose a value read from no file for every variable that a compose file requires. A light, focused review, as the pull request had two full ones: one reviewer read that commit and the compose files and tried to refute its own candidates.

## Outcome

One finding, low; four candidates refuted:

- A placeholder changes what `stop`, `down`, or `destroy` act on: refuted by reading the four compose files. No required variable is part of the name of a project, a volume, a network, or a container; the image's tag matters only to a removal of images or a pull, which the script never asks; no compose file uses a required variable without the colon, an environment file, an extension, an include, or a profile. The log of the smoke run's teardown shows every container, volume, and network of the stack removed.
- The demo's reset could change the stack by its question to the running CA, or go on wrongly: refuted; it only reads, in the check before anything is built or removed, and a failing question stops the reset.
- A start does other things, or in another order, than before that commit: refuted against the commit before it.
- The summary or the documents say what the code does not do: refuted.

**The finding (P3):** no test held that the values of `stop`, `down`, and `destroy` win over what the caller's environment already sets: with the two swapped, every test passed. The code was right. **Changed:** the joining of the caller's environment and those values is a function of `scripts/lib/stack-secrets.mjs` (`haltEnvironment`), which `scripts/stack.mjs` calls, with a test per stack; with the order swapped, three tests fail.

No behaviour changed. No Archi source is involved.

## Validation

- `scripts/lib/stack-secrets.test.mjs` and `scripts/lib/stack-command.test.mjs`: 161 tests passed; the mutation above fails three.
- `pnpm check`: passed, 3926 unit tests with 2 skipped and the 20 performance tests.
- Smoke stack with HealthyData `main` `f6071c6`: `pnpm smoke:integration` passed 161 of 161 steps, and the session's teardown removed the stack.
- Not run with Compose itself: that `stop` and `down` of the preview, production, and the demo go on when the generated files and the settings are lost. It rests on the compose files as read, the test over their required variables, the tests' stand-in that refuses what Compose refuses, and the smoke stack's teardown, which has fixed values. No action was run against the preview, production, or the demo.

## Known limitations and follow-up

- How the lock covers an interrupted session, a process that outlives it, and the stand-alone sync: issue #369.
- A preview whose kept install variant is lost: issue #370.
- The demo's reset with a wrong pin while the CA does not run: issue #374.
