# Commit summary: the review fixes of the paste's source model (#289)

## Scope

The agent's own review of pull request #334, the fix of issue #289, at its head `5a2a8e6`: eight findings, posted as a comment review with one inline comment each. None was a way around the check. Each was tested against the code before anything changed; all eight held, and the first three together changed the fix's one choice: a paste that may not copy from the model that its snapshot names is no longer refused with `403`, it leaves the images out.

## The findings and what changed

1. **The check refused every paste from another model, also one that reads nothing of it.** The one thing a paste reads of the other model is the snapshot's images; everything else comes with the snapshot, which the client holds. A paste of elements without images after the model copied from was deleted, or after the role on it was lowered, was refused where it had stored everything before, and the web holds a copy until the next one, so every paste of it was refused. **Changed:** `copySourcesOf` names a model only when the snapshot names an image (a non-empty `imagePath` at any depth of its objects and specializations), so a paste that reads nothing asks nothing.
2. **A name that is no model ID skipped the check**, so the same paste answered 200 or 403 by the spelling of the name, and the reason given for the refusal, that a missing right is told, did not hold: any client could have the images left out instead. **Changed:** there is one outcome. Without the right the images are left out, as those that the model no longer holds; the answer is the same for a model that is stored, one that is not, and a name that is no model ID.
3. **The `403` carried `required.role` without the model it was about, by its code alone, and the web reads every `403` of an edit as a change of access to the open model.** **Changed:** with finding 2 there is no `403` of the editor: the reason `Forbidden`, its status, the `403` answers that the first commit declared on three routes, and the function that sent a refusal are gone again. `apps/app-api/src/routes/operations.ts` differs from `main` only in passing the caller.
4. **The retry of a colliding write built the paste again, and read the other model again, without asking again.** **Changed:** the editor's `build` asks the caller at every build, so the retry asks too.
5. **The requirement lives in a function beside the route's declaration, so a later operation that names a model would go unchecked.** It cannot go into `x-access`, which is per route and not per operation. **Changed:** the builders take the rights as an argument whose default is "no other model", so a paste that nobody asked for reads nothing; and a test walks the contract of the operations and fails when any operation but the paste carries a text that names a model.
6. **One grant search per paste from another model, also when nothing is read, and a compound's models one after another.** **Changed:** with finding 1 only a paste that names an image asks; the models of a compound are asked together.
7. **The contract of the paste and the plan's table did not state the requirement.** **Changed:** the descriptions of the paste operation and of the snapshot's `model` say when an image is copied; `docs/end-user-authentication-plan.md` has the rule under "Rules that the matrix does not show"; the row of the ADR index says what was chosen and why.
8. **The only compound tested held the paste alone.** **Changed:** the tests have a compound of a rename, a paste from a model the caller may copy from, and one from a model the caller may not; a paste after the role was lowered; a paste that names no image; and a dry run against a model that is stored and one that is not.

## Changes

- `apps/app-api/src/models/operations.ts`: `copySourcesOf` with the image scan (without recursion, as a snapshot nests as deep as its body allows); `build` asks the caller before each build and hands the rights down to the paste, which reads another model only when it has them; no `Forbidden`.
- `apps/app-api/src/routes/operations.ts`: back to `main` but for the caller.
- `apps/app-api/src/models/operations-contract.ts` and the generated client: the two descriptions.
- `apps/app-api/test/paste-source-access.test.ts`: rewritten for the one outcome, 12 tests. With the paste reading without the rights, seven of them fail.
- `tests/integration/smoke-suite.mjs`: the step now has the matrix model's owner add an image, and its editor, its reader, and a user without a grant each paste it into a model of their own; the editor's model holds the image, the other two do not.
- `docs/adr/README.md`, `docs/testing.md`, `docs/end-user-authentication-plan.md`.

No Archi source is involved.

## Validation

- `pnpm check` passed: the generator check (the client was regenerated for the two descriptions), typecheck, lint, formatting, the architecture rules, 3373 unit tests with 2 skipped, and the 20 performance tests.
- On a fresh smoke stack with HealthyData at `main` `f6071c6` (`pnpm healthydata:check` confirmed it): `pnpm smoke:integration` passed, 155 of 155 steps, the rewritten step among them; the GUI flow `clipboard.spec.ts` passed (4 tests).
- Not run: the other GUI flows, which CI runs on the pull request.

## Known limitations and follow-up

- A user whose paste lost its images is not told why. The object is there without an image, as after a paste from a model that was deleted. That the answer names what was left out is issue #335.
- That the retry asks again had no test of its own in this commit; the second round of the review added it (`commit-summary-289-review-fixes-2.md`).
- The role of a caller is kept for five seconds (ADR-0016), so a role taken away can still copy for that long, as it can still edit.
