# 0005. RDF namespaces and reuse of existing vocabularies

- Status: Accepted
- Date: 2026-10-07
- Resolves: decision NS from [development-plan.md](../development-plan.md) §5

## Context

WebArchi stores ArchiMate models as triples in OneDB. The vocabulary IRIs appear in every stored triple and are effectively permanent. The research in [research/archimate-ontologies.md](../research/archimate-ontologies.md) found that no existing ArchiMate ontology can be adopted as the storage vocabulary:

- the only licensed, maintained, and complete candidate (`https://purl.org/archimate#`, Apache-2.0) models relationships as object properties with RDF-Star, validates with SHACL-SPARQL, and has no views; OneDB supports neither RDF-Star nor SHACL-SPARQL;
- the candidates that model relationships as resources or cover views are unlicensed and unstable.

WebArchi therefore needs its own vocabulary for relationships (as classes and resources, ADR-0003), the model structure (models, folders, properties, features, specializations), and views and diagrams. Generic vocabularies are reused where they fit: `rdfs:label` for names, `dcterms:description` for documentation, `prov:` for provenance, and SKOS for value lists.

Two questions remain: how element instances are typed, and under which base the own vocabularies live.

## Options

### Reuse strategy

1. **Own vocabulary, aligned.** All ArchiMate classes (61 element types, 11 relationship types, and the abstract categories) are defined in WebArchi's own vocabulary. Each element class and relationship class gets an explicit alignment to `https://purl.org/archimate#` (`skos:exactMatch` from class to class, and from relationship class to the corresponding object property). These alignment triples are installed with the metamodel. Interoperability with RDF tools that use `purl.org/archimate` is provided by a later export that materialises their form (relationship properties). One modelling style, no dependency on a vocabulary marked "Beta" and controlled by one person, and full compatibility with HealthyData.
2. **Reuse element classes.** Element instances are typed directly with `https://purl.org/archimate#BusinessActor` and so on. WebArchi's own vocabulary covers relationships (as classes), model structure, and diagrams. Elements are then directly readable by tools using that vocabulary, but relationships still differ, so interoperability remains partial. The stored data depends permanently on an external namespace.
3. **Adopt an existing ontology wholesale.** Rejected by the research: none is compatible with HealthyData and Archi's relationship semantics.

### Namespace base for WebArchi's own vocabularies

1. **`https://synarch.nl/ns/…`.** Under the owner's own domain and independent of the product name, so it stays valid if decision F renames the product. The IRIs need not resolve now, but can be made to serve the vocabulary documentation later.
2. **`https://w3id.org/<name>/…`.** A community-run permanent identifier service, independent of any domain, that redirects to the documentation. It needs a name now, and the product name is still open (decision F).
3. **`https://webarchi.synarch.nl/…`.** Recognisable, but bound to the working name.

### Proposed vocabulary layout

| Prefix | Namespace (with base option 1) | Contents |
| --- | --- | --- |
| `am:` | `https://synarch.nl/ns/archimate#` | ArchiMate language: element and relationship classes, abstract categories (layers, aspects), relationship attributes (`accessType`, `directed`, `strength`, junction type), `source`/`target`, viewpoints, and the relationship rules as data (ADR-0003) |
| `mdl:` | `https://synarch.nl/ns/modelling#` | Tool level: model, folder, property (ordered key/value), feature, specialization (profile), view, diagram object, connection, bounds, bendpoint, styles, and the original Archi ID |
| instances | `SEMANTIC_BASE_IRI`, default `https://synarch.nl/id/` | Per installation, configurable: `<base>model/<modelId>/<kind>/<archiId>` (development agreements §6) |

## Decision

Taken by the user on 2026-10-07, following the recommendation: reuse strategy option 1 (own vocabulary, aligned to `https://purl.org/archimate#`) with namespace base option 1 (`https://synarch.nl/ns/…`), using the vocabulary layout above.

## Consequences

- The generator produces the `am:` vocabulary from `archimate.ecore`, `relationships.xml`, and `viewpoints.xml`, including the alignment triples to `https://purl.org/archimate#` (identifiers only; no definitions or SHACL are copied from that ontology).
- Relationship types are classes (`am:ServingRelationship`), and every relationship is a resource with `am:source` and `am:target`, so relationships to relationships and junctions need no special construct.
- Names, documentation, and provenance use `rdfs:label`, `dcterms:description`, and `prov:`; enumerations and value lists use SKOS concepts.
- An RDF export in the `purl.org/archimate` form is a possible later feature for interoperability; it is not part of iteration 2.
- The `synarch.nl` IRIs do not have to resolve now. Publishing the vocabulary documentation at those IRIs is follow-up work.
