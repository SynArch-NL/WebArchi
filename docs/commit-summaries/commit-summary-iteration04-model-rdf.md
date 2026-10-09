# Commit summary: iteration 4, the package model-rdf

## Scope

Workset 4 of iteration 4: the new isomorphic package `packages/model-rdf`. It maps an in-memory model to the triples that OneDB stores, and those triples back to a model (ADR-0007). It has no HealthyData dependency.

The round trips are proved on:

- every reference model;
- the kitchen sink;
- generated models;
- the large model.

Mapped models are validated against the shapes. A defect in the text shapes that this found is fixed in its own commit (`commit-summary-iteration04-string-shapes.md`).

## Main changes

- **`packages/model-rdf`**, driven by `RDF_CLASSES`, `RDF_FEATURES`, and `RDF_TERMS` of `@webarchi/core`:
  - `triples.ts`: plain triples (`RdfTriple`, with an IRI or a typed literal as the object), independent of HealthyData's API and of RDF libraries.
  - `iris.ts`: the model IRI `<base>model/<modelId>`; resources `<model>/<kind>/<archiId>`; images `<model>/image/<path>`. Segments are percent-encoded except the unreserved characters, and a base or model ID that cannot form an IRI is refused.
  - `to-triples.ts`, `modelToTriples`:
    - one resource per object, with `rdf:type`, `mdl:model`, `mdl:container`, and `mdl:position` in a list;
    - values left out at their default, and delegated names, transient features, and the model version not stored;
    - bounds as predicates of the diagram object;
    - `mdl:targetPosition` on every connection; target lists that disagree with the connection targets are normalised;
    - images as `xsd:hexBinary`, sorted by path, at most 2 MiB each (`MAX_IMAGE_BYTES`);
    - a fixed order of the triples.
  - `from-triples.ts`, `triplesToModel`:
    - builds the objects with Archi's defaults and orders lists by position;
    - rebuilds `targetConnections`;
    - gives every diagram object bounds;
    - sets the model version that Archi writes;
    - returns the images sorted by path;
    - ignores predicates outside the mapping, such as provenance, and triples of other models;
    - treats the same triple twice as one.
  - `errors.ts`: `ModelRdfError` with reason codes for storing (`InvalidModelIri`, `DuplicateIri`, `UnresolvedReference`, `UnknownValue`, `InvalidValue`, `ImageTooLarge`) and for reading (`ModelNotFound`, `UnknownClass`, `MissingValue`, `TooManyValues`, `DuplicatePosition`, `UnexpectedResource`).
  - `plan.ts`: the stored features and mappings of each class, worked out once per class. With it, the large model maps in about 0.25 s instead of 0.7–1.9 s, and reads back in about 0.5 s instead of 2.2–3 s.
  - `hex.ts`: hexadecimal bytes without Node's `Buffer`.
- **Decisions in the mapping** (recorded in ADR-0007):
  - **Bounds.** Absent bounds and bounds at their defaults look the same once stored. On reading, every diagram object gets bounds, because Archi's editor dereferences `getBounds()` without a null check (for example `getBounds().getX()` in `com.archimatetool.editor`). None of the reference models has a diagram object without bounds.
  - **Value lists.** An access or junction type outside its value list cannot be stored (`UnknownValue`). Archi's files allow any value there, but its editor never makes one.
- **Tests:**
  - `round-trip.test.ts`:
    - 14 reference models (the models of Archi's tests that Archi opens, the five Archi 5.5 fixtures as saved by Archi, and the kitchen sink) give a canonically equal model with `compareModels`, and the same images;
    - storing the model read back gives the same triples in the same order;
    - 100 generated models (fast-check) are equal after the round trip.
  - `triple-counts.test.ts`: the triple count per reference model, as updated in ADR-0007. Archisurance has 7,082 triples and the kitchen sink 3,891.
  - `mapping.test.ts`:
    - the IRIs, the encoding, and the model ID rules;
    - what is left out, empty text, folder types, images and hexadecimal form, bounds, and the rebuilt target lists;
    - every reason code on storing and on reading.
  - `large-model.performance.ts`: the large model maps to 593,472 triples and reads back equal, within 2 s and 3 s.
  - `packages/semantic-install/test/mapped-models.test.ts`: Archisurance, the kitchen sink, the Archi 5.5 edge cases (with 𝄞), the ArchiMate 2 fixture, and 10 generated models conform to all shapes, validated as HealthyData does. `test/shacl.ts` converts model-rdf triples to quads.
- **Repository:**
  - `semantic-install` gets `@webarchi/model-rdf`, `@webarchi/archimate-io`, and `fast-check` as devDependencies.
  - The dependency-cruiser rule for isomorphic packages includes `model-rdf`.
  - `docs/development-agreements.md` adds the package to the layout and the mapping budget to §9.
  - `docs/testing.md` describes the round trips, the counts, the mapped-model validation, and the mapping budget.
  - ADR-0007 records the reading rules, the two decisions above, and the measured counts.
  - `docs/todo.md` marks workset 4 as done, sets the next step to workset 5, and adds a backlog item for the upstream report.

## Validation

- `pnpm check`: exit 0, with:
  - generate check, typecheck, lint, format, and depcruise;
  - all unit tests;
  - the performance tests, including the new mapping budget.
- **Smoke stack**, rebuilt clean at HealthyData `main` `e4bbfa1`: `pnpm smoke:integration` passes all 11 steps. The package is not used by the app-api yet, so the smoke tests are not affected; the import route of workset 6 brings the smoke test of workset 8.
- **Preview:** `pnpm stack:preview:update`, for the shapes of the fix commit; this package changes nothing in the running stacks yet.

## Limitations and follow-up

- Workset 5 converts these triples to HealthyData's triple input and writes and reads them. It also checks whether an empty string survives HealthyData's typed storage unchanged.
- The large model has 593,472 triples, more than twice HealthyData's default limit. Workset 10 measures storage near that limit, and the ADRs for A and E decide what follows.
- The images that a model stores are chosen by the caller. The import route of workset 6 passes the images that the model uses, as Archi keeps them when it saves.
