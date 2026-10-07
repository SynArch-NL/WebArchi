# Commit summary: iteration 2, ontology research and decision NS

## Scope

Workset 1 of iteration 2: investigate whether an existing ArchiMate ontology can be reused as WebArchi's RDF vocabulary, propose namespaces, and record the user's decision NS. It also starts iteration 2 in `docs/todo.md`.

## Main changes

- **New research document:** `docs/research/archimate-ontologies.md` compares seven existing ArchiMate ontologies and vocabularies on coverage, licence, maintenance, relationship modelling, views, and compatibility with HealthyData. Conclusion: none can be adopted as the storage vocabulary. The strongest candidate (`https://purl.org/archimate#`, Apache-2.0) depends on RDF-Star and SHACL-SPARQL and has no views; the candidates that model relationships as resources are unlicensed and unstable.
- **New ADR:** `docs/adr/0005-rdf-namespaces.md` (Accepted). Own vocabularies `am:` (`https://synarch.nl/ns/archimate#`) for the ArchiMate language and `mdl:` (`https://synarch.nl/ns/modelling#`) for the tool level, aligned to `https://purl.org/archimate#` with `skos:exactMatch`; instance IRIs under the configurable `SEMANTIC_BASE_IRI`, default `https://synarch.nl/id/`.
- **`docs/adr/README.md`:** lists ADR-0005.
- **`docs/development-plan.md`:** §5 marks NS as decided; iteration 2 refers to ADR-0005; §6 describes the two vocabularies and the reuse of generic vocabularies.
- **`docs/development-agreements.md`:** §6 names the default `SEMANTIC_BASE_IRI`; §12 lists NS as decided.
- **`README.md`:** the documentation overview links to `docs/research/`.
- **`docs/todo.md`:** iteration 2 with its seven worksets, workset 1 done, and workset 2 (generator) as the next step.

## Decision

| Decision | Outcome | Record |
| --- | --- | --- |
| NS | Reuse strategy option 1 (own vocabulary, aligned) and namespace base option 1 (`https://synarch.nl/ns/…`), as recommended | [ADR-0005](../adr/0005-rdf-namespaces.md) |

## Affected Archi sources

None. The research only read the external ontology repositories; no files were copied from them.

## Validation

- All relative Markdown links resolve.
- `git diff --check`: no whitespace errors.
- `pnpm check`: passed.
- **Smoke tests:** not affected; documentation only. **Preview:** no update needed.

## Limitations and follow-up

- The `synarch.nl` IRIs do not resolve yet; publishing the vocabulary documentation there is follow-up work.
- An RDF export in the `purl.org/archimate` form is a possible later interoperability feature.
- The `am:` and `mdl:` vocabularies themselves are built in worksets 2 to 4.
