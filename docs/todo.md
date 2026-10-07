# Todo

The single source for the current state of work. Updated at the start and end of every workset (see `AGENTS.md`). To resume after an interruption: read this file, check `git status`, and continue with the next step.

Last updated: 2026-10-07

## Current

- **Iteration:** 2, semantic foundation and ArchiMate rules ([development-plan.md](development-plan.md) §4)
- **Branch:** `iteration02`
- **Pull request:** not yet opened

## Worksets of iteration 2

All commit summaries are in [commit-summaries/](commit-summaries/).

| # | Workset | Status | Commit summary |
| --- | --- | --- | --- |
| 1 | Research existing ArchiMate ontologies; decision NS recorded as ADR-0005 | done | `commit-summary-iteration02-ontology-research.md` |
| 2 | Generator: Archi sources → generated metamodel tables in `packages/core` (concept types, layers and order, attributes, relationship matrix, viewpoints), tested against the XML sources; type-level matrix queries (port of `RelationshipsMatrix`); `THIRD_PARTY_NOTICES.md`; CI generator check | done | `commit-summary-iteration02-metamodel-generator.md` |
| 3 | `packages/core` rules: port relationship validation with junction rules, `hasDirectRelationship`, `getValidRelationships`, viewpoint checks, Archi-style IDs; translated Archi tests and property-based tests | done | `commit-summary-iteration02-core-rules.md` |
| 4 | RDF vocabularies `am:` and `mdl:` and TTL generation (ADR-0005, ADR-0006); SHACL shapes for structural rules, validated in unit tests with `shacl-engine` | done | `commit-summary-iteration02-rdf-vocabulary.md` |
| 5 | `packages/semantic-install`: Turtle to batch writes with skolemisation, profiles `empty` and `demo`, capability check, installation on the stacks | todo | |
| 6 | App-api `GET /api/metamodel` read from OneDB, with `@webarchi/core` in the app-api image; the rule functions take the matrix built from the installed rules (ADR-0003); smoke test | todo | |
| 7 | Iteration close: full smoke suite, preview update, plan update, pull request | todo | |

## Waiting for the user

Nothing at the moment.

## Next step

Workset 5: the installer in `packages/semantic-install`: parse the assets, skolemize the RDF list nodes into stable IRIs (HealthyData treats IRIs with `rdf:first`/`rdf:rest` as list nodes), check `GET /validation/capabilities` (`SHACL Core 1.0`) and the limits, write the profile `empty` with `POST /triples/batch` (all-or-nothing, within the 8 MiB body limit), make a repeated installation idempotent, and verify that the installed rules equal the assets. Install it on the smoke stack from `pnpm stack:test:up`, check `POST /validation/dataset`, and add the steps to the smoke suite. Profile `demo` stays empty until iteration 4.

## Decisions taken

| Decision | Outcome | Record |
| --- | --- | --- |
| D | Relationship rules as data in OneDB, enforced in the app-api | [ADR-0003](adr/0003-relationship-rules-as-data.md) |
| NS | Own vocabularies `am:` and `mdl:` under `https://synarch.nl/ns/`, aligned to `purl.org/archimate`; instance base configurable, default `https://synarch.nl/id/` | [ADR-0005](adr/0005-rdf-namespaces.md) |
| R | Hybrid kitchen sink model: written by the agent, opened, checked, and saved again by the user in Archi 5.x desktop | development plan §5, iteration 3 |
| I | Commit summaries in `docs/commit-summaries/` | [ADR-0004](adr/0004-commit-summaries-folder.md) |

## Backlog

Known follow-up work from earlier commit summaries, not yet scheduled in an iteration:

- Branch protection for `main` in GitHub (pull request required, CI green).
- Switch to Node 26 LTS once it is available; Node 25+ no longer ships corepack (ADR-0002).
- Add knip and Renovate with the first shared packages.
- Decide the licence of WebArchi itself.
- Check the licence terms of the Open Group XSDs before redistribution (iteration 17).
