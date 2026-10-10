# Todo

The single source for the current state of work. Updated at the start and end of every workset (see `AGENTS.md`). To resume after an interruption: read this file, check `git status`, and continue with the next step.

Last updated: 2026-10-10

## Current

- **Iteration:** 5, read models and model library ([development-plan.md](development-plan.md))
- **Branch:** `iteration05`, from `main` at `fca3dea` (2026-10-10, asked for by the user)
- **HealthyData:** `main` `a896b3c`, with incremental validation and a worker heap of 2048 MB in both stacks

Iteration 4 and its follow-up are merged through pull requests [#5](https://github.com/SynArch-NL/WebArchi/pull/5), [#6](https://github.com/SynArch-NL/WebArchi/pull/6), and [#7](https://github.com/SynArch-NL/WebArchi/pull/7). Their worksets are described in the development plan and in `commit-summaries/commit-summary-iteration04-*.md`.

## Worksets of iteration 5

All commit summaries are in [commit-summaries/](commit-summaries/).

| # | Workset | Status | Commit summary |
| --- | --- | --- | --- |
| 1 | Refine iteration 5 into worksets: what the RDF mapping lets read models query, what HealthyData offers, Archi's tree, search, and analysis behaviour, and the route scheme | done | `commit-summary-iteration05-refinement.md` |
| 2 | ADR-0011, read models over HealthyData: routes under the model; one targeted query plan per route with a fixed bound on HealthyData calls and no cache; the labels and order of the model tree as Archi has them; the search semantics; `Server-Timing`; how the read smoke proves that reading writes nothing | done | `commit-summary-iteration05-read-models-adr.md` |
| 3 | Generated HealthyData client `packages/healthydata-client`: types from a checked-in snapshot of HealthyData's OpenAPI (`openapi-typescript`, without its Dutch descriptions) and `openapi-fetch`; `pnpm generate:check` covers it; a contract check in CI compares the snapshot with HealthyData `main`; the app-api and the semantic installation move to it | done | `commit-summary-iteration05-healthydata-client.md` |
| 4 | Read decoding: in `packages/model-rdf`, typed read structures from resource graphs (folders, concepts, views, diagram components with bounds, bendpoints, properties, and features) without a whole model; in `packages/core`, the tree labels and order; tests against the in-memory model of `archimate-io` as the oracle | done | `commit-summary-iteration05-read-decoding.md` |
| 5 | App-api read layer: model properties, folder contents (with the "used in views" flag and the relationship ends), concept details, relations, used in views, view content, and search, each with counted HealthyData calls and `Server-Timing`; unit tests with a fake HealthyData that count the calls | done | `commit-summary-iteration05-read-layer.md` |
| 6 | Routes and contracts under `/api/models/:modelId`: the model, the tree (top level and one folder), a concept with its relations and views, a view, and the search; TypeBox schemas, OpenAPI, reason codes, and contract tests | done | `commit-summary-iteration05-read-routes.md` |
| 7 | Read smoke on `webarchi-smoke`: every route on the demo model and on imported models, compared with the in-memory model as the oracle, the call counts of `Server-Timing`, and a dataset fingerprint before and after | done | `commit-summary-iteration05-read-smoke.md` |
| 8 | Measurements: duration and HealthyData calls per route for Archisurance and the largest storable generated model (197,051 triples); budgets in the development agreements §9 | done | `commit-summary-iteration05-read-measurements.md`, report `measurements/iteration05-reads.md` |
| 9 | Iteration close: plan update, acceptance, full smoke suite, pull request with GitHub review | done up to the merge: plan and acceptance, smoke suite 36/36; pull request #8 reviewed (10 findings) and fixed; the merge is the user's | `commit-summary-iteration05-close.md`, `commit-summary-iteration05-review-fixes.md` |

## Waiting for the user

- **Merge of pull request [#8](https://github.com/SynArch-NL/WebArchi/pull/8) (iteration 5):** after green CI, by the user or on the user's explicit request.

## Next step

Wait for the user's merge of pull request #8. After the merge, iteration 6 (diagram engine spike and notation foundation) starts on a branch that the user asks for.

## Decisions taken

| Decision | Outcome | Record |
| --- | --- | --- |
| A | Diagrams stored as triples, as ADR-0007 maps them | [ADR-0008](adr/0008-diagram-storage.md) |
| B | The current state with provenance as the last change; no history in the validated dataset | [ADR-0009](adr/0009-current-state-with-provenance.md) |
| E | Several models per dataset within a capacity budget of 200,000 triples (raised from 120,000 by the user on 2026-10-09); option 1 stays since HealthyData validates incrementally | [ADR-0010](adr/0010-models-per-dataset.md) |
| D | Relationship rules as data in OneDB, enforced in the app-api | [ADR-0003](adr/0003-relationship-rules-as-data.md) |
| NS | Own vocabularies `am:` and `mdl:` under `https://synarch.nl/ns/`, aligned to `purl.org/archimate`; instance base configurable, default `https://synarch.nl/id/` | [ADR-0005](adr/0005-rdf-namespaces.md) |
| K | Images in OneDB, at most 2 MiB each: SVG images as their SVG source (`xsd:string`), other images as `xsd:hexBinary`; new images preferably SVG (revised by the user on 2026-10-09) | [ADR-0007](adr/0007-rdf-mapping-of-models.md) |
| R | Hybrid kitchen sink model: written by the agent, opened, checked, and saved again by the user in Archi 5.x desktop | development plan §5, iteration 3 |
| I | Commit summaries in `docs/commit-summaries/` | [ADR-0004](adr/0004-commit-summaries-folder.md) |

## Backlog

Known follow-up work from earlier commit summaries, not yet scheduled in an iteration:

- Branch protection for `main` in GitHub (pull request required, CI green).
- Switch to Node 26 LTS once it is available; Node 25+ no longer ships corepack (ADR-0002).
- Add knip and Renovate with the first shared packages.
- Decide the licence of WebArchi itself.
- Check the licence terms of the Open Group XSDs before redistribution (iteration 17).
- The `xsd:string` bug of rdf-validation 0.1.1 is reported upstream (2026-10-09, with the user's approval): issue [rdf-ext/rdf-validation#17](https://github.com/rdf-ext/rdf-validation/issues/17) and pull request [rdf-ext/rdf-validation#18](https://github.com/rdf-ext/rdf-validation/pull/18), from the fork `SynArch-NL/rdf-validation`. Follow them; return to `sh:datatype xsd:string` once a fixed release reaches shacl-engine and HealthyData (`commit-summary-iteration04-string-shapes.md`, analysis in `commit-summary-iteration04-rdf-validation-analysis.md`).
- Before the editing iterations (iteration 9): under the install variant `demo`, every update restores the demo model to the file, so edits to it would not survive an update. Decide then whether the demo model is installed only when it is missing, or stays a fixture (`commit-summary-iteration04-followup-review-fixes.md`).
- The search of the model tree answers every match, without a limit (3,646 on a model at the capacity budget). Decide a limit with a count, or paging, with the reading GUI of iteration 7 (review of pull request #8, finding 10).
- HealthyData accepts inserts through `POST /triples` and `POST /triples/batch` without the mutation token; only `POST /triples/transaction` requires it. The stacks listen on `127.0.0.1` only; production hosting (iteration 22) has to close this, generically in HealthyData or in the network.
