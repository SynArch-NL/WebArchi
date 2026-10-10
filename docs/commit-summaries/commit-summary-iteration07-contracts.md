# Commit summary: iteration 7, the contracts of the workbench

## Scope

Workset 3 of iteration 7, on the branch `iteration07`: the contract matrix of the workbench, step 3 and 4 of the GUI slice protocol (development agreements §11). The read models of iteration 5 and the import and export of iteration 4 cover most needs. This workset adds what the workbench still lacked, and a web client typed by the app-api's own OpenAPI contract.

## The contract matrix

| Need of the workbench | Contract | Status |
| --- | --- | --- |
| The model library, import, export | `GET /api/models`, `POST /api/models/import`, `GET /api/models/{modelId}/export` | iteration 4 |
| The model and its properties | `GET /api/models/{modelId}` | iteration 5 |
| The tree and its folders | `GET /api/models/{modelId}/tree`, `/tree/{folderId}` | iteration 5; **the folder's documentation and properties added** |
| Viewpoint filter of the tree | a relationship node in the tree | **the classes of its ends added** (`sourceType`, `targetType`) |
| Search filter | `GET /api/models/{modelId}/search` | iteration 5; **a limit with a count added** |
| A concept: Main, Properties, Analysis | `/concepts/{conceptId}`, `/relations`, `/views` | iteration 5 |
| A view in the editor area, and its properties | `GET /api/models/{modelId}/views/{viewId}` | iteration 5 (concepts with their figure attributes since iteration 6) |
| Hints and icons | static assets generated from Archi's sources | worksets 5 and 9, no app-api contract |

Every route only reads, except the import, which existed before. None of these changes adds a HealthyData call.

## Main changes

- **`apps/app-api/src/models/read-contract.ts`:**
  - `FolderResponse` has `documentation` and `properties`;
  - `TreeNode` has `sourceType` and `targetType` for a relationship;
  - `SearchQuery` has `limit` (1 to `MAX_SEARCH_LIMIT`, 5,000; by default `DEFAULT_SEARCH_LIMIT`, 1,000);
  - `SearchResponse` has `total`, and its folders are those of the matches answered.
- **`apps/app-api/src/models/reader.ts`:**
  - the folder read gets its own properties in the same search as its contents (the `Property` class joins the type pattern), so it makes no extra HealthyData call;
  - relationship ends carry their class next to their label, for every tree node;
  - the search answers the first matches up to the limit, with the count of all.
- **`apps/app-api/src/routes/read-models.ts`:** the limit of the search.
- **`packages/app-api-client`** (new):
  - `openapi/app-api.openapi.json`, a snapshot of the app-api's OpenAPI contract, with keys in a fixed order;
  - `src/generated/app-api.ts`, the types generated from it with `openapi-typescript`;
  - `src/index.ts`: `createAppApi` (openapi-fetch; by default the origin of the page), named response types (`TreeNode`, `FolderResponse`, `ConceptDetails`, `ViewContent`, `SearchResponse`, and others), and `expectData` with `AppApiError`, which carries the app-api's reason.
- **`scripts/generate-app-api-client.mjs`** (new, `pnpm generate:app-api-client`):
  - builds the app-api's routes with stand-in dependencies and writes the snapshot and the types;
  - `--check` is part of `pnpm generate:check`, so a contract change without a regenerated client fails `pnpm check` and CI.
- **Tests:**
  - `apps/app-api/test/reader.test.ts`:
    - the folder's documentation and properties for every folder of Archisurance;
    - a folder with its own properties;
    - the limit and the count;
    - the end classes of relationships;
    - the tree oracle knows the end classes.
  - `apps/app-api/test/read-routes.test.ts`: the limit and its validation.
  - `packages/app-api-client/test/client.test.ts`: the typed call with path parameters, and the error with the app-api's reason.
- `tests/integration/read-smoke.mjs`: the tree oracle knows the end classes, and every folder's documentation and properties are checked against the file.
- `.dependency-cruiser.cjs`: the client counts as browser code.
- `eslint.config.mjs`: the generated types of both clients.
- `package.json`: the generator script and the check.
- `docs/todo.md`: workset 3 done, and the next step.

## Choices

- **The search limit.**
  - The default of 1,000 answers every search of Archisurance whole (143 matches for "a").
  - The largest model of iteration 5 had 3,646 matches. The tree now shows the first 1,000 in Archi's order and says how many there are; the user can narrow the search.
  - Paging was not chosen, because a tree is filtered, not paged.
- **The app-api's descriptions stay in the snapshot.** They are English and document the contract, unlike HealthyData's Dutch prose, which that snapshot leaves out.
- **MSW fixtures** come with the shell in workset 4, where MSW is set up. They take the types of this client, so their shape is the contract's.

## Validation

- `pnpm check` passed with 788 tests: generate check (the metamodel, the HealthyData client, and the new app-api client), typecheck, lint, format, dependency rules (213 modules), tests, and performance.
- **Integration smoke:** 37/37 steps passed on a fresh smoke stack, with HealthyData at `main` `a896b3c` (`pnpm healthydata:check`: preview and test OK).
  - The tree steps check every folder's documentation and properties, and the end classes of every relationship node, for the demo model (26 folders, at most 7 calls) and the imported kitchen sink (12 folders).
  - The search steps check the matches with their count.
- **Preview:** updated with `pnpm stack:preview:update`, install profile `demo` kept, data kept.
- **Not run:** `pnpm measure:reads`. Its search on the large model now answers 1,000 of 3,646 matches, so its next run measures the limited search.
- **HealthyData:** `main` `a896b3c`.
