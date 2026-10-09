# Commit summary: iteration 4, the smoke test of import, export, and round trip

## Scope

Workset 8 of iteration 4: the smoke suite on `webarchi-smoke` now covers the storage of models end to end, through the app-api and HealthyData `main`:

- import, list, and export;
- canonical comparison with the imported files;
- a second round trip;
- a refused file;
- the dataset audit afterwards.

It takes over the manual checks of worksets 6 and 7.

## Main changes

- **`tests/integration/smoke-suite.mjs`**, eight new steps:
  - import Archisurance (296 concepts, 17 views) and the kitchen sink (4 images) through `POST /api/models/import`: `201`, a `location`, and the counts;
  - list both through `GET /api/models`, with their file names;
  - export both through `GET /api/models/:id/export`. Each export must be canonically equal to its file (`loadArchimateFile` and `compareModels`, imported from `packages/archimate-io` and `packages/core`), with byte-equal images and the imported file name as the download name;
  - import the export of the kitchen sink again and check that its export is byte for byte the first;
  - refuse the Archi 5.5 edge cases with `400` `ModelCheckFailed` and the checker report;
  - answer an unknown model with `404` `ModelNotFound`;
  - audit the dataset after the imports as well as before; the audit is now one function with its duration.
- **More in the suite:**
  - The OpenAPI step checks the three model routes.
  - An import has 30 seconds, including HealthyData's validation of the dataset.
  - The header says that the suite writes models into the smoke stack, which its data may hold.
- **CI** (`.github/workflows/ci.yml`): the `integration-smoke` job checks out the Archi submodule (for Archisurance), sets up pnpm, and installs the dependencies before it starts the stack.
- **Documentation:**
  - `docs/testing.md` lists every step of the suite, how it treats the smoke data, and the new setup of the CI job.
  - `docs/todo.md`: workset 8 is done, and the next step is the installation profile `demo`.

## Validation

- **Smoke stack**, rebuilt clean at HealthyData `main` `993c2da`: `pnpm smoke:integration` passes all 19 steps.

  | Step | Result |
  | --- | --- |
  | Import of Archisurance | 7,085 triples in 1.8 s |
  | Import of the kitchen sink | 3,894 triples in 1.4 s |
  | Exports | 127 ms and 81 ms |
  | Second round trip | 12,297 equal bytes |
  | Refusal | 5 checker problems |
  | Dataset audit | 270 ms before, 707 ms after the imports |

- **The same suite again on the stack** that kept the models: all 19 steps pass; the list has 5 models.
- `pnpm check`: exit 0.
- **CI:** the changed `integration-smoke` job runs with the next push of this branch.
- **Preview:** no update needed; only tests, CI, and documentation change.

## Limitations and follow-up

- The suite imports models but does not remove them, because there is no deletion yet; a clean run starts from a rebuilt smoke stack.
- Workset 10 measures larger models and the cost per mutation as the dataset grows.
