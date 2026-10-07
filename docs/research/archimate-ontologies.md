# Research: existing ArchiMate ontologies and RDF vocabularies

Status: research for decision NS (iteration 2, workset 1), 2026-10-07. The resulting proposal is [ADR-0005](../adr/0005-rdf-namespaces.md).

## Question

Before WebArchi defines its own RDF vocabulary, can it reuse an existing ArchiMate ontology, completely or in part? And which namespace base should WebArchi's own terms use? The IRIs chosen here end up in every stored triple, so they are effectively permanent.

## Criteria

| Criterion | Why it matters for WebArchi |
| --- | --- |
| Coverage of ArchiMate 3.2 | All 61 element types and 11 relationship types (archi-analysis §3.1). |
| Licence | Reusing files requires a licence compatible with WebArchi; without a licence, files cannot be copied. |
| Maintenance and stability | The vocabulary IRIs must remain valid for the lifetime of the data. |
| Relationships as resources | ArchiMate relationships have an ID, name, documentation, properties, and specializations, can appear in views, and can be the source or target of other relationships (archi-analysis §3.1). Relationship types as classes fit ADR-0003 and development plan §6. |
| Views and diagrams | WebArchi must store Archi views faithfully: bounds, bendpoints, styles, features (archi-analysis §3.3–§3.4). |
| Compatibility with HealthyData | OneDB stores plain triples: no RDF-Star (quoted triples), no named graphs, no native blank nodes (skolemized IRIs are fine), no language tags. HealthyData validates with SHACL Core and rejects SHACL-SPARQL (development agreements §3). |

## Candidates

| Candidate | Namespace | Licence | Last activity | ArchiMate | Relationships | Views | HealthyData fit |
| --- | --- | --- | --- | --- | --- | --- | --- |
| [AlbertoDMendoza/archimate_ontology](https://github.com/AlbertoDMendoza/archimate_ontology) | `https://purl.org/archimate#` | Apache-2.0 | 2026-09 | 3.2, complete | `owl:ObjectProperty` between elements; metadata through RDF-Star | no | poor: RDF-Star, 70 SHACL-SPARQL usages, many blank nodes |
| [floresbakker/OntoArchimate](https://github.com/floresbakker/OntoArchimate) | `https://data.rijksfinancien.nl/archimate/model/def/` | none | 2025-12 | 3.x | resources (`archimate:Relationship` with `from`, `to`, and the type as a property value) | yes, SVG-oriented | poor: named graphs (TriG); "Unstable, work in progress" |
| [bp4mc2/archimate2rdf](https://github.com/bp4mc2/archimate2rdf) | `https://bp4mc2.org/def/archimate` | none | 2022-09 | 3.x (from the exchange XSD) | `owl:ObjectProperty` | no ("diagrams are currently not supported") | moderate; inactive |
| [archimatetool/OWLExchange](https://github.com/archimatetool/OWLExchange) | ArchiMate v0.06 OWL | no repository licence | 2015-01, archived | 2.x | open issue in its own README | no | not relevant |
| [nfigay/archimate.owl](https://github.com/nfigay/archimate.owl) | own | none | 2020-04 | 3.0 | OWL 2 | no | not examined further; inactive and unlicensed |
| [ikm-group/ArchiMEO](https://github.com/ikm-group/ArchiMEO) | `http://ikm-group.ch/archiMEO/archimate#` | none | 2014-11 | 2.x | research ontology | no | not relevant |
| [yasenstar/ArchiMate_Ontology](https://github.com/yasenstar/ArchiMate_Ontology) | own | GPL-3.0 | 2026-07 | 3.2 | Protégé learning project | no | not examined further; GPL and a learning project |

### AlbertoDMendoza/archimate_ontology (the strongest candidate)

- **Content:**
  - an OWL ontology (`ontology/archimate.ttl`, 104 `owl:Class` declarations including the abstract categories);
  - SKOS definitions;
  - three levels of SHACL validation;
  - a version of `relationships.xml` in which uppercase letters mark direct relationships;
  - derivation rules from Appendix B;
  - profile support.
- **Licence:** Apache-2.0 for the formalisation. The definitions derived from the specification text remain © The Open Group (stated in `dct:rights`).
- **Namespace:** `https://purl.org/archimate#`, a PURL controlled by the author. The ontology is marked `owl:versionInfo "Beta"`.
- **Relationships:** modelled as OWL object properties (`:Actor1 archimate:assignment :Process1`). Identity and attributes are attached with RDF-Star (`<< :Actor1 archimate:assignment :Process1 >> archimate:identifier "rel_001"`). Junctions refer to relationships through the same pattern.
- **Profiles:** user profiles are modelled as OWL subclasses (class level), whereas Archi's specializations are model-level data (name, concept type, image).
- **Validation:** `archimate_validation_core.ttl` and `archimate_validation_metamodel.ttl` together use SHACL-SPARQL constructs 70 times; `archimate_validation_relationships.ttl` encodes the relationship matrix with about 1,500 blank-node constructs.
- **Not covered:** views, diagrams, and tool-level data (folders, features, bounds).

**Fit for WebArchi:**

- RDF-Star is not supported by OneDB, so relationship identity, names, and properties cannot be stored in this form.
- The SHACL-SPARQL shapes are rejected by HealthyData.
- The relationship matrix as SHACL contradicts ADR-0003, which keeps it out of SHACL for performance.
- The **element class IRIs** (`https://purl.org/archimate#BusinessActor` and so on) are reusable as identifiers. They follow the specification names and are unlikely to change.
- Noteworthy for later: the derivation rules and the direct/derived distinction in its `relationships.xml` (Apache-2.0) may be useful once WebArchi supports derived relationships. WebArchi's generator keeps Archi's `relationships.xml` as the source (`AGENTS.md`).

### floresbakker/OntoArchimate

- **Content:** six vocabularies: ArchiMate core and serialisation, ArchiXML, and ArchiSVG. Relationships are resources: `rdf:type archimate:Relationship`, with `archimate:from`, `archimate:to`, and the relationship type as the value of `archimate:relationship`. Views are depicted resources (`foaf:depicts`), oriented towards SVG output.
- **Fit for WebArchi:**
  - no licence file, so the files cannot be reused;
  - self-declared "Unstable, work in progress";
  - all data in named graphs (TriG), which OneDB does not have;
  - relationship types as property values, not classes.

  The idea of relationships as resources matches WebArchi's needs.

### bp4mc2/archimate2rdf

- **Content:** a translator from the Open Group exchange format to RDF, with an ontology generated from the exchange XSD. Elements are classes, relationships are object properties, and access types are subproperties.
- **Fit for WebArchi:** no licence file, inactive since 2022, and no diagrams. Its README makes an observation that still holds: *"no official archimate ontology exists"*.

## Conclusion

No existing ontology can be adopted as WebArchi's storage vocabulary:

- **Licences:** the only licensed, maintained, and complete candidate (Mendoza, Apache-2.0) models relationships as properties with RDF-Star, uses SHACL-SPARQL, and has no views. All three conflict with HealthyData's storage limits or with Archi's relationship semantics. The candidates that do model relationships as resources or cover views are unlicensed and unstable.
- **Usable parts:** the element class IRIs of `https://purl.org/archimate#` are stable identifiers that can be reused or aligned with.
- **Interoperability:** because the candidates disagree on how relationships are modelled, interoperability at the RDF level requires a mapping or an export step anyway. There is no common target to store in directly.

So WebArchi needs its own vocabulary for at least the relationships (as classes and resources), the model structure, and the diagrams. The remaining question is whether element instances are typed with `purl.org/archimate` classes directly, or with WebArchi's own classes that are aligned to them. The options and the recommendation are in [ADR-0005](../adr/0005-rdf-namespaces.md).

## Sources

- AlbertoDMendoza/archimate_ontology: repository, README, `ontology/archimate.ttl` header and design notes, and the validation files (examined 2026-10-07).
- floresbakker/OntoArchimate: README, `specification/archimate - core.trig`, `examples/ArchimateBasicModel.trig`.
- bp4mc2/archimate2rdf: README.
- archimatetool/OWLExchange: README.
- Repository metadata (licence, activity, archive status) through the GitHub API.
