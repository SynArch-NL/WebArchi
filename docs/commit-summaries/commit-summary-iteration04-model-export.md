# Commit summary: iteration 4, the list and export of models

## Scope

Workset 7 of iteration 4: `GET /api/models` and `GET /api/models/:id/export`.

- A stored model is read back from OneDB and written as the `.archimate` file that Archi saves.
- Both routes only read.
- On the smoke stack, the full round trip (import, export, import again) gives the same model.

## Main changes

- **The catalog** (`apps/app-api/src/models/catalog.ts`):
  - `list` reads the subjects of type `mdl:Model` and keeps those under the base IRI of the installation. Each entry has its ID, IRI, name, source file, and import time, sorted by name and then by import time.
  - `exportFile` turns the ID into the model IRI and reads the model through the model store, with `dcterms:source` as an extra predicate.
  - It maps the model back with `triplesToModel` and writes it with `writeArchimateFile`: an archive with the images the model uses, or plain XML.
  - The file name is the imported file, or the model name, cleaned of characters that file systems or headers do not take.
  - Reason codes: `ModelNotFound` (an unknown or impossible ID, or no stored model resource); `StoredModelInvalid` (the triples do not form a model, or the model has problems of Archi's model checker); and `StorageUnavailable`.
- **The routes** (`apps/app-api/src/routes/models.ts`):
  - `GET /api/models` answers `200` or `503`.
  - `GET /api/models/:id/export` answers with the file as `application/octet-stream`. The `content-disposition` has an ASCII fallback and the UTF-8 name (RFC 6266, `attachment`).
  - The export answers `404`, `500` (logged as an error), or `503` in the error shape of the app-api. A model ID is checked by the schema (unreserved characters, at most 200), so an impossible ID answers `400` `InvalidRequest`.
  - Both routes appear in the OpenAPI.
- **`packages/model-rdf`**: `modelIdOf` gives the model ID of a model IRI under a base, and `isModelId` checks one. Route IDs and IRIs are translated only through these helpers and `modelIri`.
- **The app** wires the catalog; the server shares one model store between the import and the catalog.
- **Tests** (`apps/app-api/test/models.test.ts`, formerly `models-import.test.ts`):
  - the list, without a model under another base;
  - the export of Archisurance as XML, canonically equal to the file, with its imported name;
  - the export of `model_zipped` as an archive with its images, named after the model;
  - no write while listing or exporting;
  - `404` for an unknown model, `400` for an impossible ID, and `500` for stored triples that do not form a model;
  - the download name of a non-ASCII file name.

  `model-rdf` tests cover `modelIdOf` and `isModelId`; the OpenAPI test lists the two routes.
- **Documentation:**
  - ADR-0007 describes the list and the export, with their reason codes and measurements.
  - `docs/todo.md`: workset 7 is done, and the next step is the smoke test of workset 8.

## Validation

- `pnpm check`: exit 0, with 89 app-api tests.
- **Smoke stack**, rebuilt clean at HealthyData `main` `993c2da`, through the real app-api by a scratch script, not committed; workset 8 makes it a smoke test:

  | Model | Export | Result |
  | --- | --- | --- |
  | Archisurance | 180 ms | 110 KB of XML |
  | Kitchen sink | 174 ms | an archive with its 4 images |
  | `model_zipped` | 23 ms | an archive with its 2 images |

  - Each is canonically equal to the original file, with byte-equal images.
  - Each export imports again, and its second export is byte for byte the first.
  - `GET /api/models` listed the 6 models.
  - `pnpm smoke:integration` passes all 11 steps.
- **Preview:** `pnpm stack:preview:update`.

## Limitations and follow-up

- The export of a large model reads a page of 100 subjects per request from HealthyData. Workset 10 measures it against the read budget of the development agreements §9 (10 s).
- Deleting a stored model is not part of this iteration.
