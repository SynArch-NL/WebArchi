# Commit summary: the agent's review of the first edit's answer (#76, #112)

## Scope

This commit fixes the findings of the agent's own review of fa151d6, at high effort, posted on pull request #244.

## The review and its outcome

Six candidate findings. Each was first refuted where possible; four held.

1. **The answer may carry properties outside the contract.** fast-json-stringify wrote only what the schema names. `JSON.stringify` writes what the editor returns. **Fixed in the tests, and stated:**
   - the tests hold every answer of an operation to the contract with no property beyond it. `expectExactResult` in `apps/app-api/test/operations-app.ts` compiles `OperationResult` with every object closed (`additionalProperties: false`), and checks each `200` answer of `operate` and of the import into a model;
   - all 746 tests of the app-api pass with it, so no answer carried such a property;
   - a property that a client adds to its own operation may come back to that client in the inverse, as the editor echoes the client's operation in places. That stays: it reaches no one else.
   - Stripping the answer at run time was measured and dropped: TypeBox's `Clean` took 30 to 54 ms per answer, interpreted or compiled, and warming the schema's serializer with a sample of every operation left 40 ms on a nested union.
2. **`Value.Check` could not catch a property beyond the contract,** as the contract's objects mostly do not close themselves. **Fixed** by the closed check of 1.
3. **The content-type assertions passed without the fix as well.** **Fixed:** both routes' tests spy on `JSON.stringify` and expect it to have written the answer. Without the fix both tests fail; the compound's then took 1.2 s.
4. **The refusals still go through the schema's serializer,** with the union of targets in `conflicts`. Measured: the first `409` costs 19 ms at its first use, and nothing after it. **Not fixed, stated** in the report as a limitation; it is no work to do.

Not fixed, refuted:

- **A route-level `serializerCompiler` instead of a serializer per reply.** Each route has one `200` path, and `sendResult` names the policy beside it; the spy of 3 fails a later path that returns the result plainly.
- **The coercion and the throw of fast-json-stringify are gone.** The coercion hid a wrong type silently, for example `null` as `""`. The closed check of 1 holds the types as well, at every operation of the tests.

The first summary said that an answer with a field beyond the contract fails. That held for a rename only. It is corrected, and marks the correction.

## Validation

- `pnpm check` passed: 3216 unit tests, with 1 skipped, and the performance tests; the app-api's 746 among them with the closed check.
- The code of the routes did not change, beyond a comment. The probe and the smoke run of the first summary stand.
