# Architecture decision records (ADRs)

Every architecture decision gets its own file `NNNN-<topic>.md` in this folder. The format follows a light variant of MADR. A decision is not rewritten: a revision is a new ADR that supersedes the old one.

| ADR | Decision | Status |
| --- | --- | --- |
| [0001](0001-archi-source-as-submodule.md) | Archi source code as a git submodule at a fixed upstream commit | Accepted |
| [0002](0002-pnpm-workspaces.md) | pnpm workspaces as package manager | Accepted |
| [0003](0003-relationship-rules-as-data.md) | Relationship rules as data, enforced in the app-api | Accepted |
| [0004](0004-commit-summaries-folder.md) | Commit summaries in `docs/commit-summaries/` | Accepted |
| [0005](0005-rdf-namespaces.md) | RDF namespaces: own vocabularies under `https://synarch.nl/ns/`, aligned to `purl.org/archimate` | Accepted |
| [0006](0006-metamodel-in-rdf.md) | The ArchiMate metamodel in RDF: naming, rules as data, and structural shapes | Accepted |
| [0007](0007-rdf-mapping-of-models.md) | The RDF mapping of models: IRIs with model scope, generated predicates, explicit order, SVG images as text and other images as `xsd:hexBinary` | Accepted |
| [0008](0008-diagram-storage.md) | Diagram storage as triples (decision A) | Accepted |
| [0009](0009-current-state-with-provenance.md) | Current state with provenance, no history in the dataset (decision B) | Accepted |
| [0010](0010-models-per-dataset.md) | Several models per dataset, within a capacity budget (decision E) | Accepted |
| [0011](0011-read-models-over-healthydata.md) | Read models over HealthyData: routes under the model, a bounded query plan per route without a cache, and the model tree as Archi orders and labels it | Accepted |
| [0012](0012-diagram-engine.md) | The diagram engine: an own SVG engine on the notation package (decision C) | Accepted |
| [0013](0013-ui-language.md) | The language of the user interface: English, with an i18n structure (decision G) | Accepted |
| [0014](0014-operations-api.md) | The operations API: one route, versions per object, the last change per model, and undo by inverse operations | Accepted |
| [0015](0015-access-to-healthydata.md) | Access to HealthyData: one client per caller with the least scopes, the actor as `x-on-behalf-of`, the secrets per stack, and the certificates | Accepted |
| [0016](0016-end-user-authentication-and-https.md) | End-user authentication, authorization, and HTTPS: local accounts, levels and roles as grants, stateless sessions, and TLS for the web (decision H) | Accepted |
| [0017](0017-email-login-and-one-time-codes.md) | The e-mail address as the login, its verification, and one-time codes by mail (iteration 20c) | Accepted |

The decisions that are still open are in [development-agreements.md](../development-agreements.md) §12.

## Template

```md
# NNNN. <Title>

- Status: Proposed | Accepted | Superseded by NNNN
- Date: YYYY-MM-DD

## Context

## Options

## Decision

## Consequences
```
