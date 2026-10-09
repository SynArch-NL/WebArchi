# Commit summary: iteration 4, the installation profile `demo`

## Scope

Workset 9 of iteration 4. The installation profile `demo` now stores Archisurance as an example model, next to the semantic assets that `empty` installs. It goes through the same mapping as an import (`modelToTriples` of `packages/model-rdf`) and uses a fixed model ID, `demo-archisurance`. A repeated installation recognises the model and changes nothing. An older demo model is brought up to date in one transaction, together with older assets. The smoke stack now installs `demo`; the preview stays on `empty` until the user decides.

## Main changes

- **The demo model** (`packages/semantic-install/src/demo-model.ts`, new):
  - `demoModelTriples(baseIri)` loads the asset with `loadArchimateFile` and refuses a file with model-checker problems.
  - It maps the model under `<base>model/demo-archisurance`, including the images it uses (Archisurance has none).
  - It adds the provenance:
    - `prov:wasAttributedTo <base>actor/installation`;
    - `dcterms:source "Archisurance.archimate"`;
    - no `prov:generatedAtTime`: a time would differ at every installation and make the model stale.
  - `MODEL_OBJECT_KIND` gives the object kind of every predicate of model data, so that the installer reads the model without RDF metadata, as the app-api does. A predicate outside the mapping reads as text; such a triple is never part of the demo model, so it is found stale.
- **The installer** (`src/install.ts`):
  - `InstallationState` now has one part per kind of data: `assets` and, for `demo`, `demoModel`, each with its expected, installed, missing, and stale triples. New helpers: `isCurrent`, `expectedTriples`, and `describeState` (one log line per part).
  - The installed demo model is read as the app-api reads a model:
    - the triples of the model resource, with metadata;
    - the triples of every subject whose `mdl:model` is the model, without metadata.
  - Stale triples of the assets and of the demo model are replaced in one transaction (with the mutation token), so that new shapes and the demo model that conforms to them arrive together.
  - Missing triples are added in batches: the assets first, then the demo model in one batch of its own. A model split over two batches could refer to resources that the first batch does not have yet; the installer refuses a demo model that does not fit in one batch.
  - `installProfile(client, profile, { semanticBaseIri, log })` replaces the earlier `log` argument.
- **The HealthyData client of the installer** (`src/healthydata.ts`): `triplesOfSubjectsWith(predicate, objectIri, objectKind?)` searches subjects by any predicate and IRI object. `triplesOfSubjectsOfType` now uses it.
- **Shared helpers:**
  - `toQuads` and `uniqueQuads` moved to `src/triples.ts`; `test/shacl.ts` reuses `toQuads`.
  - The provenance predicates (`PROVENANCE`) and `provenanceObject` moved from the app-api to `packages/model-rdf/src/provenance.ts`, so the import and the installation write them the same way. `XSD_DATE_TIME` joins the datatype constants.
  - The app-api's importer and catalogue import them from there; their behaviour is unchanged.
- **CLI** (`src/cli.ts`, `src/cli-args.ts`):
  - `WEBARCHI_SEMANTIC_BASE_IRI` sets the base of the demo model, with the same default and the same check as the app-api (an absolute IRI that ends with a slash).
  - `check` prints one line per part.
- **Generator** (`scripts/lib/generate.mjs`): copies Archi's `tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate` to `packages/semantic-install/assets/generated/Archisurance.archimate`, with LF line endings. `generate:check` covers it like the other generated files.
- **Packaging:**
  - `packages/semantic-install` depends on `@webarchi/archimate-io` and `@webarchi/model-rdf` at runtime (they were dev dependencies).
  - `infra/docker/semantic-install.Dockerfile` copies both packages.
- **Stacks:**
  - `infra/docker/docker-compose.test.yml` installs `demo`.
  - `docker-compose.preview.yml` keeps `empty`, with a comment.
- **Smoke suite** (`tests/integration/smoke-suite.mjs`), two new steps (21 in total):
  - the installation profile `demo` is current, by the installer's own read-only comparison;
  - `GET /api/models` lists `demo-archisurance` with its source and no import time, and its export is canonically equal to Archisurance.
- **Tests:**
  - `test/demo-model.test.ts` (new): the demo triples equal the mapping of Archisurance plus the provenance, are the same at every call, follow the configured base IRI, conform to the shapes, and have a known object kind for every predicate.
  - `test/install.test.ts`, the profile `demo`:
    - installs in two batches;
    - a repeated installation writes nothing;
    - the demo model is added to installed assets without the token;
    - a stale demo model and stale assets are replaced in one transaction, and only with the token;
    - the configured base IRI is used;
    - `empty` leaves the demo model alone.
  - The fake HealthyData honours the predicate of a subject search, and the CLI tests cover `WEBARCHI_SEMANTIC_BASE_IRI`.
- **Documentation:**
  - ADR-0007: the demo model (fixed ID, provenance without a time, same base IRI as the app-api).
  - Development agreements §4: the installation order and the profile `demo`.
  - `docs/testing.md`: the new smoke steps, and which profile each stack installs.
  - `THIRD_PARTY_NOTICES.md`: the copied Archisurance file.
  - `docs/todo.md`: workset 9 done, the preview question under "Waiting for the user", and workset 10 as the next step.

## Archi sources

- `archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate` is copied unchanged, apart from line endings, under Archi's MIT licence.
- No Archi code is ported in this workset.

## Deviation from the earlier agreement

Development agreements §4 said that profile data comes before the shape set, which comes last. The demo model now follows the shapes, in a batch of its own. HealthyData therefore validates it against the complete shapes when it is inserted, and a partial model never reaches the dataset. Stale data and stale shapes are still replaced together in one transaction. §4 has been updated.

## Validation

- `pnpm check`: exit 0 (598 unit and contract tests, plus the performance budgets).
- **Smoke stack**, rebuilt clean at HealthyData `main` `993c2da` (`pnpm healthydata:check`: OK):
  - The installation logs 17,083 asset triples and 7,084 demo model triples, all inserted.
  - `pnpm smoke:integration` passes all 21 steps:
    - export of the demo model: 110,250 bytes in 149 ms;
    - import of Archisurance next to it: 7,085 triples in 2.1 s;
    - dataset audit: 594 ms before and 1.2 s after the imports.
- **Idempotency on the real stack:**
  - A second `pnpm stack:test:up` logs "0 missing, 0 stale" for both parts, and "current, 0 inserted, 0 deleted".
  - A triple added by hand to the demo model resource was found stale at the next start and replaced through the transaction ("updated, 0 inserted, 1 deleted").
- **CI:** the run of the previous commit `125ecf4`, including the smoke job, was green. This commit's run follows the push.
- **Preview:** `pnpm stack:preview:update`, because the app-api and the installer changed. The preview keeps `empty` and its data.

## Limitations and follow-up

- Whether the preview installs `demo` is the user's decision; until then it stays `empty`.
- The installer and the app-api must be given the same `WEBARCHI_SEMANTIC_BASE_IRI`. Neither stack sets it, so both use the default.
- An import of Archisurance next to the demo model gives a second model with the same name; the list tells them apart by source and import time.
- Workset 10 measures larger datasets; the demo model adds 7,084 triples to every smoke stack.
