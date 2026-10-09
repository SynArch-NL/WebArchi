# Commit summary: iteration 4, refinement

## Scope

Workset 1 of iteration 4 (RDF mapping and storage spike): the iteration refined into twelve worksets, based on HealthyData `main` and on what iteration 3 delivered. Documentation only.

## Sources studied

- `docs/development-plan.md` (iteration 4), `docs/development-agreements.md` §3 (HealthyData as storage), §6 (identity), §7 (mutations), and §12 (decisions A, B, E, and K), ADR-0005 (namespaces), and ADR-0006 (the metamodel in RDF).
- HealthyData `main` at `e4bbfa1`: `README.md` (typed values, SHACL Core validation, `POST /triples/transaction`, limits), `docs/api/api-layer.md`, and the transaction controller (which routes require the mutation token).
- The app-api (`apps/app-api/src`: HealthyData client, metamodel service, routes) and the stack configuration.

## Findings

- **Capacity:** HealthyData stores at most 250,000 triples by default, for the whole dataset including the semantic assets (about 16,000 triples). The large model of iteration 3 (about 63,000 objects) will need several hundred thousand triples, so it cannot be stored whole. Its import measures the behaviour at the limit and must be refused with a clear reason.
- **Atomicity:** there is no transaction across requests, and a request body is limited to 8 MiB by default (configurable up to 64 MiB). For an atomic import, one model should be one write; the WebArchi stacks will raise the body limit, and the app-api checks the capacity before writing.
- **Security:** only `POST /triples/transaction` requires the mutation token; inserts through `POST /triples` and `POST /triples/batch` do not. The stacks listen on `127.0.0.1` only; production hosting has to close this (backlog).
- **Iteration 3 as the base:** the generated metamodel tables drive the mapping as they drive the parser and serialiser. `compareModels` judges the round trip. The reference models, the kitchen sink, and `buildLargeModel` are the measurement inputs. Delegated features need no triples.
- **Images:** the kitchen sink and `model_zipped` contain images, so decision K (images in OneDB or not) has to be settled for this iteration. It is listed for the user with a recommendation in `docs/todo.md`.

## Worksets

1. this refinement;
2. ADR-0007: the RDF mapping of models;
3. the generated `mdl:` vocabulary and shapes of model data;
4. the new package `packages/model-rdf` with round trips without HealthyData;
5. the app-api storage layer (atomic writes, reading a model, the capacity check);
6. `POST /api/models/import`;
7. `GET /api/models` and the export;
8. the smoke test of import, export, and round trip;
9. the installation profile `demo`;
10. the measurements;
11. the ADRs for A, B, and E with budgets;
12. the close.

## Main changes

- `docs/todo.md`: iteration 4 with its worksets, decision K as an open question for the user, the next step, and a backlog item on the unprotected insert routes.
- `docs/development-plan.md`: the refinement of iteration 4.

## Validation

- `pnpm format:check` and `git diff --check`: passed. Documentation only, so no tests were run.
- **Smoke tests:** not affected. **Preview:** no update needed.
