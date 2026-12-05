# Commit summary: the review fixes of the demo reset's pin check (#374)

Refs #374.

## Scope

The agent's own review of pull request #407 at `7c55fe4`, in its full form: reviewer agents per angle (correctness, regressions, and edge cases; security and tests; documentation and the rules of this repository), then a second agent that tried to refute every finding. Of four candidates two were refuted; two findings stand, both P3. Both are fixed here.

## Fixed

- **The case "goes on with the pin of the root that the CA serves, running or not" did not show that the reset goes on (P3).** It asserted only what stderr lacked, so a `requirePinOfKeptCa` in `scripts/stack.mjs` that refused a matching pin with other words passed it. Both runs of the case in `scripts/lib/stack-command.test.mjs` now assert that the reset stopped at the step after the pin's check, the checkout's: exit code 1, no "The stack has not been changed." (the ending of every refusal of the pin's check), and the checkout's refusal ("The checkout has ... changes", "Nothing has been changed."). So that the checkout refuses in any checkout, a clean one of `main` included, the case runs the script with `GIT_INDEX_FILE` set to an empty index in the scripts' temporary folder, which makes every file of the checkout a change; nothing after the checkout's check runs.
- **"Demo stack" in `docs/testing.md` did not list the reset's refusal of a pin when the CA's root cannot be read (P3).** The list of the reset's refusals now names it, with its causes (the volume holds no `certs/root_ca.crt`, or the reader's image cannot be pulled) and its way out (`pnpm stack:demo:update`, which compares the pin once the CA runs, then the reset), as ADR-0018 and `infra/docker/README.md` already did.

## Refuted

- New type errors in files on `scripts/typecheck-pending.json`: `docs/testing.md` allows errors in listed files; the change adds no file to the list and keeps the count of `scripts/lib/pki.mjs`. Narrowing the others is the work of the files' own entries on that list.
- ADR-0018 amended in place without an "Amended" line in its header: the ADR marks its amendments inline with the issue, as it did for #321, and the changed bullet carries "(issue #374)".

## Validation

- The changed case was seen to fail with a mutant of `requirePinOfKeptCa` that throws `demo: refused` when `keptPinProblem` returns `null`; without the change the case passed that mutant. `scripts/lib/stack-command.test.mjs`, `scripts/lib/pki.test.mjs`, and `scripts/lib/demo-reset.test.mjs` pass (130 tests).
- `pnpm check`: passed after the last change to code (generated files, type check, lint, format, documents, dependency rules; 348 test files with 5,119 tests passed and 2 skipped; 20 performance tests).
- No stack was started: the change touches a test of the demo's reset, run with the stand-in for Docker, and a document. HealthyData `main` at the time: `f6071c6`, not used by any test here.

## Known limitations and follow-up

None beyond those of `commit-summary-374-demo-reset-pin-checked-first.md`.
