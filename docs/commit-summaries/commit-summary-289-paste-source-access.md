# Commit summary: a paste reads images only from a model that its caller may copy from (#289)

## Scope

Issue #289, a high finding of the quality review 2026-12 (#333). A `paste` names the model it copies from in its body (`snapshot.model`), and the app-api read the images at the snapshot's paths from that model. Only the model in the path was authorised, so a signed-in user without any grant on a model could read an image of it, given its path, by a paste into a model of their own.

The branch is `fix/289-paste-source-access` from `main` at `1d6aafd`.

## Changes

- **The rule** (`AGENTS.md`, development agreements §2, a row in the ADR index): a model that a request names outside its path is authorised with the role its use needs, like the model in the path, and nothing of it is read before that.
- **`apps/app-api/src/access/requirement.ts`:** `COPY_SOURCE_ROLE`, the role that a copy needs on the model copied from: `editor`, as the plan's table gives it to the snapshot. The snapshot route declares its requirement with it, so the copy and the paste have one definition.
- **`apps/app-api/src/access/authorization.ts`:** `mayCopyFrom(session, modelIri)`, the caller's role on a model by a grant against that role. A level gives no role, so a grant administrator without a grant may not.
- **`apps/app-api/src/models/operations.ts`:**
  - `copySourcesOf(operation, modelId)`: the other models that an operation copies from, which is the snapshot's model of a paste, by itself or in a compound, when it is another model's ID. A name that is no model ID names no model.
  - `apply(modelId, request, caller)` takes the caller as a required argument and asks `caller.mayCopyFrom` for each of those models before anything is read. Without the right it throws the new reason `Forbidden`.
  - The paste reads its images from the model that the same function names, so the check and the read cannot name different models.
- **`apps/app-api/src/routes/operations.ts`:** `Forbidden` answers `403` with `required: { role }`, as the authorization's own refusal does; the three routes declare the `403` answer, which the authorization gave on them already. The two identical blocks that sent a refused operation are one function, as the new field had to go into both.
- **`apps/app-api/src/app.ts`:** the caller of a request: with end users, the authorization's `mayCopyFrom` for the request's session; without them every caller may, as for the routes' own models.
- **The contract:** `packages/app-api-client/openapi/app-api.openapi.json` and the generated client have the `403` answer of the three routes and the sentence about the paste.

The answer is the same whether the other model is stored or not, so it tells nothing about a model's existence. The agent chose the refusal over a paste that leaves the images out: a missing right is told, not hidden. A paste after the model copied from was deleted, or after the role on it was taken away, is therefore refused where it lost its images before.

Comparable places, checked: `modelIri(` is built from a request's body in two places, this one and `body.modelId` of `POST /api/templates`, which the authorization checks by the route's declaration. The import into a model and `replaceModel` name no other model. No other operation type carries a model's ID.

No Archi source is involved.

## Tests

- `apps/app-api/test/paste-source-access.test.ts`, over HealthyData in memory, with a real model of another user that holds an image:
  - a user without a grant, a reader of the model, and a model admin without a grant are each refused with `403 Forbidden` and the required role, and their own model holds no image afterwards;
  - the refusal holds for a dry run and inside a compound, and equals the one for a model that is not stored;
  - an editor of the model gets the image copied;
  - a paste within the model and one whose snapshot's name is no model ID ask nothing;
  - `copySourcesOf` by itself.

  With the check switched off, six of its nine tests fail. It is a file of its own: the tests of `authorization.test.ts` build on each other's state.
- `tests/integration/smoke-suite.mjs`: a step after the 401/403 matrix, in which a user without a grant on the matrix model and its reader paste with a snapshot that names it.

## Validation

- `pnpm check` passed: the generator check (the client was regenerated for the `403` answers), typecheck, lint, formatting, the architecture rules, 3370 unit tests with 2 skipped, and the 20 performance tests.
- On a fresh smoke stack with HealthyData at `main` `f6071c6` (`pnpm healthydata:check` confirmed it): `pnpm smoke:integration` passed, 155 of 155 steps, the new step among them; the GUI flow `clipboard.spec.ts` passed (4 tests), which copies and pastes within a model and into another model of the same user.
- Not run: the other GUI flows, which CI runs on the pull request. No flow of the suite pastes from a model of another user.

## Known limitations and follow-up

- The web shows the refusal as the app-api words it, as it shows every refused edit, and reads the model again as after any `403` of an edit. It has no text of its own for it.
- The preview gets the change with its next update after the merge.
- The other entries where an ID in a body or a limit is left to a default are their own issues of the review: #294, #323 (tests of the template mark, of the same kind as this guard).
