# Commit summary: iteration 9, the check of a read against the last change

## Scope

Workset 15 of iteration 9 (the model edits API), on the branch `iteration09`. A read that takes several HealthyData calls is checked against the model's last change, as ADR-0011 and ADR-0014 foresaw:

- every read route of a model's content but the image reads the model's own triples before and after its calls;
- when they differ, a write came in between, and the read is repeated once; the second answer stands;
- the export reads a whole model the same way: its own triples before and after the pages of its other resources.

Every edit replaces the model's last change, the semantic installation replaces a demo model, and a delete removes a model. Equal own triples, by their IDs, therefore mean that no write came in between.

## Archi sources

None: Archi holds a model in memory and has no reads of several calls.

## Main changes

**`apps/app-api/src/models/reader.ts`:**

- `consistent` runs a read between two reads of the model's own triples, compared by their triple IDs, and once more when they differ;
- every route but the image runs in it: the model, the tree, a folder, a concept, its relations and views, a view, the search, the tree path, and the property keys;
- the search refuses invalid criteria before the check, so a refused search still costs no call;
- `READ_ATTEMPTS` (2) and `READ_CHECK_CALLS` (2) are exported for the tests and the read smoke.

**`apps/app-api/src/models/model-store.ts`:** `read`, which the export uses, reads the model's own triples before and after the pages of its other resources, and repeats the pages once when they differ.

**`docs/adr/0011-read-models-over-healthydata.md`:** the check as built, and its two calls per route next to the route table.

## Tests

**`apps/app-api/test/read-check.test.ts` (new)**, with a writer that renames a concept and replaces the model's last change between the calls of a read:

- a read without a write makes its own calls plus the two of the check;
- a write after the first check makes the read repeat once, and the answer shows the new state;
- writes that keep coming end the read after its second attempt;
- the read of a whole model for the export repeats its pages once after a write, and holds the new state.

**The bounds:** `reader.test.ts`, `read-routes.test.ts`, and `tests/integration/read-smoke.mjs` count the two calls of the check (`READ_CHECK_CALLS`).

**An error found while testing:** the first version of the store's read added the model's other resources to the array of its second read of the model's own triples, so the comparison always found a difference and every export read twice. The test of the export's check found it; the second read is now copied first.

## Validation

- **`pnpm check`:** passed with 1153 tests and the 6 performance budgets.
- **Integration smoke:** 64/64 steps on a smoke stack rebuilt from clean:
  - every read route makes exactly two calls more than before;
  - the slowest view of the demo model took 341 ms (345 ms before), of the kitchen sink 283 ms (219 ms before);
  - reading wrote nothing: the dataset fingerprint is unchanged.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept.
- **HealthyData:** `main` `a323979`.
- **Not measured again:** the opening of a view of 500 objects in the browser (iteration 8, 2 s budget). The check adds two calls of about 10 ms each; workset 16 measures the budgets.

## Known limitations and follow-up

- **A write that does not touch the model's own triples is not seen by the check.** Every write of the app-api and of the semantic installation does touch them; a direct write to HealthyData by another client might not.
- **Next:** workset 16, a property-based test of random operations and their inverses, and the mutation budget measured.
