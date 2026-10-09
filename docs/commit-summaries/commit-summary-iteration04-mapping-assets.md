# Commit summary: iteration 4, the generated mapping table, mdl: vocabulary, and shapes

## Scope

Workset 3 of iteration 4: the RDF mapping of ADR-0007 is generated from the Archi metamodel into one description. Three outputs are rendered from it:

- the mapping table in `packages/core`;
- the whole `mdl:` vocabulary;
- the SHACL shapes of the stored tool structure.

The installer installs the new assets. The mapping of real models follows in workset 4 (`packages/model-rdf`).

## Main changes

- **Generator** (`scripts/lib/`):
  - `rdf-mapping.mjs` builds the mapping from the metamodel:
    - the RDF class and IRI kind of every class;
    - per feature: a literal with its datatype, a value from a value list, a reference, contained resources with the IRI segment of objects without an Archi ID, inlined (the bounds), derived (`targetConnections`), or omitted;
    - the `mdl:` predicates with domain and range;
    - the contained classes;
    - the folder types as a value list.
  - It fails on:
    - two features that would share a predicate, unless the predicate is one of the three shared ones (`mdl:value`, `mdl:textPosition`, `mdl:imagePath`, which must agree on range and count);
    - a feature named like a structure term;
    - a hand-made name that `archimate.ecore` does not have;
    - a type it cannot store;
    - contained objects without an Archi ID and without an IRI segment;
    - a class with an Archi ID but no IRI kind;
    - a left-out Java interface that gets features.
  - The ADR-0007 renames are applied: `Folder.type` → `mdl:folderType`, `DiagramModelArchimateObject.type` → `mdl:figure`, `DiagramModelConnection.type` → `mdl:connectionStyle`, its `source` and `target` → `mdl:connectionSource` and `mdl:connectionTarget`, and `Profiles.profiles` → `mdl:profile`.
  - Further mapping rules:
    - every `name` is `rdfs:label`, `documentation` is `dcterms:description`, and the ID is `mdl:archiId`;
    - `ArchimateModel` is `mdl:Model`;
    - the Java interfaces `Adapter` and `Cloneable` get no class;
    - `Lockable.locked` is not mapped, because no class in `archimate.ecore` has it.
  - `rdf-mapping-typescript.mjs` renders `packages/core/src/generated/rdf-mapping.ts`: `RDF_CLASSES` (typed over every stored class name, so a missing class fails the typecheck), `RDF_FEATURES`, and `RDF_TERMS`. `@webarchi/core` exports them.
  - `modelling-turtle.mjs` renders `assets/generated/modelling.ttl` (the `mdl:` vocabulary: classes with their tool hierarchy, properties with domain and range, and the `mdl:FolderTypes` SKOS scheme with Archi's labels) and `assets/generated/modelling-shapes.ttl`.
  - `metamodel-turtle.mjs` only exports its helpers now; `generate.mjs` adds the three outputs.
- **Shapes of the tool structure:**
  - Shapes on classes check what every resource must have:
    - `mdl:model` for every resource of a model;
    - `mdl:container` for contained resources, and `mdl:position` (an `xsd:int` from 0) for resources in a list, concepts included;
    - a non-empty `mdl:archiId` for every `mdl:Identifier`;
    - the element, relationship, ends, and `mdl:targetPosition` of diagram components;
    - the path and bytes of an image;
    - at most one name and documentation.
  - Shapes on predicates (`sh:targetSubjectsOf`) check the other values: at most one, of the right datatype, value list, or class, and only where they are stored.
  - A measurement with shacl-engine on 20,000 diagram objects decided this split; ADR-0007 records the numbers.
- **Semantic install:**
  - The hand-written `assets/modelling.ttl` is removed.
  - `SEMANTIC_ASSETS` now lists `generated/modelling.ttl` first and `generated/modelling-shapes.ttl` last.
  - The assets grow from 16,368 to 17,059 triples.
  - An existing installation is updated: on the smoke stack 692 triples were inserted and 1 stale triple was replaced.
- **Tests:**
  - `scripts/lib/rdf-mapping.test.mjs`: the mapping of archi-master and each failure above.
  - `packages/core/test/rdf-mapping.test.ts`: every feature of every concrete class has a mapping; the IRI kinds; the generic predicates and renames; one datatype per predicate; containment and segments; derived, omitted, and delegated features; the value lists.
  - `packages/semantic-install/test/model-data.ts`: a hand-made stored model that uses every predicate with a shape, including folders, a profile, concepts with properties and a feature, two views with every kind of diagram component, a bendpoint, metadata, and an image.
  - `modelling-shapes.test.ts`: the structure, Archi IDs, diagram references, images, names, and stored values, breaking one thing at a time.
  - `shapes.test.ts` now uses the shared model; concepts there also have their folder and position.
  - `vocabulary.test.ts`: the `mdl:` classes, hierarchy, predicates, and folder types against the core tables, and that every predicate shape targets the subjects of its own path.
  - `test/shacl.ts` gets readable short forms for violations.
- **Smoke suite:** checks that the `mdl:` vocabulary (`mdl:FolderType-business`) and the model shapes (`shape:ListMember-position`) are installed.
- **Documentation:**
  - ADR-0007 gets the section on the generated table, vocabulary, and shapes, with the measurement and the asset count.
  - ADR-0006 is marked as amended by ADR-0007.
  - `THIRD_PARTY_NOTICES.md` lists `rdf-mapping.ts`.
  - The development agreements §8 and `docs/testing.md` describe the new outputs and tests.
  - `docs/todo.md`: workset 3 is done and the next step is workset 4.

## Validation

- `pnpm check`: exit 0, with:
  - generate check, typecheck, lint, format, and depcruise;
  - 474 tests in 39 files;
  - the performance test.
- **Smoke stack**, rebuilt with `pnpm stack:test:up`:
  - HealthyData at `origin/main` `e4bbfa1`, confirmed by `pnpm healthydata:check`;
  - `pnpm smoke:integration`: all 11 steps pass, including the new asset check and the dataset validation.
- **A probe on the smoke HealthyData**, with two all-or-nothing batches that nothing stored:
  - a folder without structure was refused with `shape:Contained-container` and `shape:ListMember-position`;
  - a complete folder with an integer `mdl:fillColor` was refused with `shape:fillColor`.
  - This confirms that HealthyData's engine applies both kinds of shapes.
- **Preview:** updated with `pnpm stack:preview:update` after the commit, so that it installs the new assets.

## Limitations and follow-up

- How bounds that are absent differ from bounds at their defaults (`0, 0, -1, -1`) is decided in workset 4. With the defaults left out, they look the same when stored.
- `Profiles.profiles` is a list in `archimate.ecore`; the shapes allow one profile, as Archi's model checker does (`MultipleProfiles`).
- The cost of the shapes on a full dataset is measured in workset 10; the measurement here covered diagram objects only.
