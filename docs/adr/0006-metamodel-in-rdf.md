# 0006. The ArchiMate metamodel in RDF: naming, rules as data, and structural shapes

- Status: Accepted
- Date: 2026-10-07
- Builds on: [ADR-0003](0003-relationship-rules-as-data.md) (relationship rules as data) and [ADR-0005](0005-rdf-namespaces.md) (namespaces)
- Amended by: [ADR-0007](0007-rdf-mapping-of-models.md), which generates the `mdl:` vocabulary as well, adds the shapes of the tool structure, and checks text as literals instead of `xsd:string`

## Context

ADR-0005 decided that WebArchi uses its own vocabularies `am:` (`https://synarch.nl/ns/archimate#`) and `mdl:` (`https://synarch.nl/ns/modelling#`), aligned to `https://purl.org/archimate#`. ADR-0003 decided that the relationship rules and viewpoints are installed in OneDB as data, and that SHACL guards only the structure of model data. This ADR records how the metamodel is expressed in RDF, within HealthyData's storage contract:

- no language tags, no named graphs, and a fixed set of literal datatypes;
- no native blank nodes; HealthyData treats IRIs with `rdf:first` and `rdf:rest` as the structural blank nodes of RDF lists;
- SHACL Core only, validated against the whole graph (shapes and data in one snapshot) on every mutation, within 30 seconds and 250,000 stored triples.

The IRIs end up in every stored triple, so their naming is effectively permanent.

## Decision

**Generation.** `scripts/generate-metamodel.mjs` renders the `am:` vocabulary, the rules, the viewpoints, and the shapes as Turtle into `packages/semantic-install/assets/generated/`, from the same metamodel description as the TypeScript tables of `packages/core`. Only the minimal `mdl:` vocabulary (`assets/modelling.ttl`) is written by hand.

**Naming.**

| Kind | Pattern | Examples |
| --- | --- | --- |
| Concept classes | `am:` + the `archimate.ecore` class name | `am:BusinessActor`, `am:ServingRelationship`, `am:ActiveStructureElement` |
| Renamed classes | the language roots follow the ArchiMate specification; Archi's misspelling is corrected | `am:Concept`, `am:Element`, `am:Relationship` (for `ArchimateConcept`, `ArchimateElement`, `ArchimateRelationship`), `am:DependencyRelationship` (for `DependendencyRelationship`) |
| Properties | lowerCamelCase: the `archimate.ecore` feature name | `am:source`, `am:target`, `am:accessType`, `am:directed`, `am:strength`; `Junction.type` becomes `am:junctionType` |
| Individuals | `am:<Kind>-<key>` | `am:AccessType-read`, `am:JunctionType-or`, `am:Viewpoint-organization`, `am:RelationshipRule-BusinessActor-BusinessRole` |
| Shapes | `https://synarch.nl/ns/shapes#` (prefix `shape:`), `<Class>` and `<Class>-<property>` | `shape:Concept`, `shape:Relationship-source` |

Common concept attributes reuse generic vocabularies: the name is `rdfs:label`, the documentation `dcterms:description`. The Archi ID is `mdl:archiId`, and every resource of a model links to its model with `mdl:model`. Labels of concept classes are Archi's default names (`Business Actor`, `Serving relation`), without language tags.

**Classes.** Every class of `archimate.ecore` below `ArchimateConcept` becomes an `owl:Class` with `rdfs:subClassOf` to its supertypes in that hierarchy. Tool-level interfaces (`Nameable`, `Properties`, …) are left out. Each of the 72 concrete classes has `skos:exactMatch` to `https://purl.org/archimate#`: element classes to the class with the same name, relationship classes to the object property (`am:ServingRelationship` to `pam:serving`). Only these identifiers are used from that ontology.

**Value lists.** The access types (`IAccessRelationship`) and junction types (`IJunction`) are SKOS concept schemes (`am:AccessTypes`, `am:JunctionTypes`). Each value has `skos:notation` with the value that Archi stores (`0`–`3`; `""` and `or`). `am:accessType` and `am:junctionType` point to these concepts.

**Relationship rules as data.** Each relationship class has its key letter (`am:relationshipKey "v"`). Each source and target pair that allows at least one relationship is an `am:RelationshipRule` with `am:ruleSource`, `am:ruleTarget`, and `am:relationshipKeys` holding the key letters exactly as in `relationships.xml`, so that uppercase letters for direct relationships survive. `am:Relationship` stands for the pseudo concept `Relationship`. This keeps the 11,569 allowed combinations in 3,841 resources and 15,375 triples, instead of one resource per combination (about 46,000 triples).

**Viewpoints as data.** Each viewpoint is an `am:Viewpoint` with `am:viewpointId` (the ID that `.archimate` files use), `rdfs:label`, and one `am:allowedConcept` per allowed class, collections expanded. The procedural rules (Junction and Grouping always allowed; an empty list allows everything) stay in `packages/core` and are described in `rdfs:comment`.

**Shapes.** SHACL Core shapes guard the structure of model data only:

- every `am:Concept`: exactly one `mdl:model` (an `mdl:Model`) and one non-empty `mdl:archiId`; at most one `rdfs:label` and one `dcterms:description`, as strings;
- every `am:Relationship`: exactly one `am:source` and one `am:target`, each an `am:Concept` (through `rdfs:subClassOf`);
- the attributes that concept classes declare in `archimate.ecore`: at most one value, of the right datatype or from the value list (`sh:in`).

The static metamodel data (classes, rules, viewpoints, value lists) has no shapes. Shapes on it would add almost 4,000 focus nodes to every validation; the installation compares that data with the generated assets instead (ADR-0003). Whether a concept has exactly one concrete concept class is checked in the app-api, not with SHACL.

**Blank nodes.** The assets use blank nodes only for the RDF lists of `sh:in`. The installer skolemizes them into IRIs, which HealthyData recognises as list nodes.

## Consequences

- The assets hold 16,368 triples, of which 15,375 are rules. A test keeps the total below 20,000; iteration 4 measures what this costs per mutation and may choose a more compact form of the rules if needed.
- When Archi changes, `pnpm generate:metamodel` updates the tables and the Turtle together; the tests of `packages/semantic-install` check that both say the same.
- `mdl:` grows with the RDF mapping of models, folders, properties, features, and views in iteration 4. The shapes grow with it.
- Report entries from HealthyData name the `shape:` IRIs, which the app-api can translate into reason codes.
