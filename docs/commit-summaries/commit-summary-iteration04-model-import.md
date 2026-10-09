# Commit summary: iteration 4, the import of models

## Scope

Workset 6 of iteration 4: `POST /api/models/import`. An `.archimate` file becomes a stored model:

- opened as Archi opens it, and refused when Archi would not save it;
- mapped under a new model ID with its provenance;
- written all or nothing through the model store of workset 5.

Every refusal answers with a reason code in the error shape of the app-api.

## Main changes

- **The import** (`apps/app-api/src/models/import.ts`):
  1. `loadArchimateFile` opens the file. An `ArchimateParseError` becomes `InvalidFile` with the problems found; problems of Archi's model checker become `ModelCheckFailed` with the report.
  2. The model is stored with the images that it uses (`imagePathsOf`), as Archi keeps them when it saves.
  3. A new model ID comes from `randomUUID`.
  4. `modelToTriples` maps the model. Its errors become reason codes (`UnknownValue`, `DuplicateIri`, `UnresolvedReference`, `InvalidValue`, `ImageTooLarge`).
  5. The provenance of ADR-0007 is added: `prov:wasAttributedTo` with the single local actor `<SEMANTIC_BASE_IRI>actor/local` (decision H is still open), `prov:generatedAtTime`, and `dcterms:source` when a file name is given.
  6. The model store writes the triples; its reason codes are passed on.

  The result holds the model ID and IRI, the name, the source, the import time, the counts (elements, relationships, views, images, triples), the warnings, and the compatibility handlers that ran.
- **The route** (`apps/app-api/src/routes/models.ts`):
  - `POST /api/models/import` takes the file as `application/octet-stream`, with an optional `fileName`, up to `WEBARCHI_IMPORT_MAX_BYTES` (32 MiB by default).
  - It answers `201` with a `location` of `/api/models/<id>`.
  - The statuses follow the development agreements §7: `400` for a file or model that cannot be stored as it is, `413` for one that is too large, `415` for another media type, `507` for a dataset without room, and `503` when HealthyData cannot do the write.
  - The errors add `issues` or `violations` to the error shape. The contract is TypeBox and appears in the OpenAPI.
- **The app:**
  - A global error handler and a not-found handler answer every error, including Fastify's own (`RequestBodyTooLarge`, `UnsupportedMediaType`, `InvalidRequest`) and an unknown route (`NotFound`), in the error shape of the app-api.
  - The server wires the model store and the importer.
  - The configuration adds `WEBARCHI_SEMANTIC_BASE_IRI` (default `https://synarch.nl/id/`, an absolute IRI ending with a slash) and `WEBARCHI_IMPORT_MAX_BYTES`.
  - `@webarchi/archimate-io` becomes a runtime dependency of the app-api, and its Dockerfile copies it.
- **Tests:**
  - `models-import.test.ts`:
    - Archisurance is imported with its provenance and counts, and read back from the store as the same model;
    - `model_zipped` with its two images, and a new ID per import;
    - a file that is no model, an empty request, the model-checker report of the Archi 5.5 edge cases, and a junction type outside its value list;
    - another media type, a body above the limit, and a file name above 255 characters;
    - every failure of HealthyData with its status and code, and the SHACL violations passed on;
    - an unknown route.
  - Config tests cover the two new settings. The OpenAPI test lists the new route.
- **Documentation:**
  - ADR-0007 describes the import route, its reason codes, and the actor IRI.
  - Development agreements §7 lists the statuses of an import and the one error shape. The Archisurance figures in §3 are corrected: 296 concepts, 17 views, 7,082 triples. The earlier 313 counted the views with the concepts.
  - `docs/todo.md`: workset 6 is done and the next step is workset 7.

## Validation

- `pnpm check`: exit 0.
- **Smoke stack**, rebuilt clean at HealthyData `main` `993c2da`, by hand with `curl` against the app-api (port 3201):

  | File | Status | Time | Result |
  | --- | --- | --- | --- |
  | Archisurance | `201` | 2.0 s | 120 elements, 176 relationships, 17 views, 7,085 triples |
  | Kitchen sink | `201` | 1.5 s | 4 images, 3,894 triples |
  | Archi 5.5 edge cases | `400` | | `ModelCheckFailed` with the `WrongFolder` problems of its junctions |

  After that, `POST /validation/dataset` is valid, `pnpm smoke:integration` passes all 11 steps, and the OpenAPI lists `/api/models/import`.
- **Preview:** `pnpm stack:preview:update`; no model was imported into the preview.
- The smoke suite does not import yet. Workset 8 adds import, export, and round trip once workset 7 has the export.

## Limitations and follow-up

- The import reads the whole file into memory. That is fine within the 32 MiB limit; streaming is not needed yet.
- Nothing lists, reads, or deletes stored models yet (workset 7, and deletion later).
