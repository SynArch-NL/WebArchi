# Commit summary: iteration 4, the RDF mapping of models (ADR-0007)

## Scope

Workset 2 of iteration 4: the design of the mapping between the in-memory model and OneDB, recorded as ADR-0007, and decision K (images). Documentation only; the mapping is built in worksets 3 and 4.

## Main changes

- **ADR-0007** (`docs/adr/0007-rdf-mapping-of-models.md`):
  - **Generated.** The mapping is driven by `METAMODEL_CLASSES`, and its table (classes, predicates, datatypes, renames) is generated into core, so the vocabulary, the shapes, and `packages/model-rdf` share one source.
  - **IRIs with model scope.** A model is `<SEMANTIC_BASE_IRI>model/<modelId>`, with a new random `modelId` per import. Resources with an Archi ID are `<model IRI>/<kind>/<archiId>` (kinds `folder`, `concept`, `profile`, `view`, `component`), with the ID percent-encoded. Objects without an ID are `<owner IRI>/<list>/<index>`. Every resource has `mdl:model`, and those with an Archi ID also `mdl:archiId`.
  - **Classes and predicates.** Concepts keep their `am:` classes; tool classes are `mdl:` plus the ecore class name, with their abstract supertypes. Names are `rdfs:label` and documentation `dcterms:description` everywhere. The other tool features are `mdl:` plus the feature name, except four qualified names for one name with several meanings: `mdl:folderType`, `mdl:figure`, `mdl:connectionStyle`, and `mdl:connectionSource`/`mdl:connectionTarget`. Bounds are attributes of the diagram object; `FolderType` values are SKOS concepts.
  - **Structure and order.** `mdl:container` and `mdl:position` (an `xsd:int` from 0) record the structure and the order; RDF lists were rejected, at two triples per item. `targetConnections` is rebuilt from `mdl:targetPosition` on each connection.
  - **Left out:** default values, delegated features, and the model version.
  - **Images** are `mdl:Image` resources with `mdl:imageData` as `xsd:hexBinary`, at most 2 MiB each.
  - **Provenance** on the model: `prov:wasAttributedTo`, `prov:generatedAtTime`, and `dcterms:source`.
  - **Writing and reading.** An import is one atomic write after a capacity check; reading takes the subjects with `mdl:model`.
  - **Diagram storage** starts as option (1) of decision A, everything as triples, with geometry and style as plain predicates, so a compact form can replace them later.
- **The triple estimate** of the ADR, counted over the in-memory models under this mapping: Archisurance about 7,100 triples, the kitchen sink about 3,900, the large model about 593,000. With the default limit a model can be about 40 % of the large model; the measurements and the ADRs for A and E take it from there.
- **Decision K** (taken by the user, 2026-10-08): images in OneDB as `xsd:hexBinary`. It is recorded in the development agreements (§3 and §12), the decisions of `docs/todo.md`, and ADR-0007.
- `docs/adr/README.md` lists ADR-0007; `docs/todo.md`: workset 2 done, the next step, nothing waiting for the user.

## Validation

- `pnpm format:check` and `git diff --check`: passed. Documentation only, so no tests were run; the triple estimate came from a script over the in-memory models (Archisurance, the kitchen sink, and `buildLargeModel`) that was not committed.
- **Smoke tests:** not affected. **Preview:** no update needed.

## Limitations and follow-up

- Workset 3 generates the table, the vocabulary, and the shapes; workset 4 implements and proves the mapping with round trips.
- Whether an empty string survives HealthyData's typed storage unchanged is checked in workset 5, against a running HealthyData.
