# Commit summary: iteration 2, installing the semantic assets in HealthyData

## Scope

Workset 5 of iteration 2: the installer of `packages/semantic-install`, which puts the assets of workset 4 into HealthyData, and its place in both stacks. It skolemizes the RDF list nodes, checks HealthyData's capabilities, adds missing triples, replaces stale triples of older assets, and verifies the result.

## Main changes

- **`packages/semantic-install/src/`:**
  - `skolemize.ts`: replaces the blank nodes of RDF lists by IRIs under `https://synarch.nl/.well-known/genid/`. An IRI depends on the subject and predicate that hold the list, the position, and the remaining members, so the same content always gets the same IRI. Other blank nodes are rejected.
  - `triples.ts`: the profiles `empty` and `demo` (both the five assets until iteration 4 adds the example model), `profileTriples`, and a canonical triple key that is the same for parsed assets and HealthyData reads.
  - `healthydata.ts`: a client for the routes the installation uses: `GET /validation/capabilities`, `POST /triples/subjects/search`, `GET /triples`, `POST /triples/batch` (all-or-nothing), `POST /triples/transaction` (dry run, then commit with the state hash), and `POST /validation/dataset`. Writes use HealthyData's structured term form, so literals need no escaping.
  - `install.ts`: `readInstallationState` finds the asset triples by `rdf:type` under `https://synarch.nl/ns/` and follows the references to list nodes; it reports missing and stale triples. `installProfile` requires `SHACL Core 1.0` and room for the assets, adds missing triples in batches below the body limit (one batch today), replaces stale ones in one transaction (only with the mutation token), then verifies that the installed triples equal the assets and that `POST /validation/dataset` conforms. Without changes it writes nothing and skips the audit.
  - `cli.ts`: `install` and `check`, configured with `HEALTHYDATA_API_BASE_URL`, `HEALTHYDATA_MUTATION_TOKEN`, and `WEBARCHI_INSTALL_PROFILE`.
- **Stacks:** a one-off service `semantic-install` in `docker-compose.test.yml` and `docker-compose.preview.yml`, built from the new `infra/docker/semantic-install.Dockerfile` (Node 24 runs the TypeScript sources; only the production dependency `n3` is installed). It runs after `healthydata-api` is healthy; the `app-api` starts only after it has completed successfully. The smoke stack passes its fixed test token, the preview its generated token.
- **Smoke suite** (`tests/integration/smoke-suite.mjs`): two new read-only steps: the semantic assets are installed (25 viewpoints, the rule BusinessActor → BusinessRole has `fiotv`), and `POST /validation/dataset` conforms.
- **Tests** (`packages/semantic-install/test/`):
  - `skolemize.test.ts`: content-based IRIs that do not depend on blank node labels or other content, different IRIs for different lists, rejection of other blank nodes, and no blank nodes in the profile;
  - `install.test.ts` with `fake-healthydata.ts` (an in-memory stand-in for the HealthyData routes): a fresh installation in one batch, a repeated installation without writes, adding missing triples without the token, refusing stale triples without the token, replacing them with the token in one dry run and commit, leaving model data alone, the capability checks, and the batch splitting.
- **Token rule:** `AGENTS.md` and development agreements §3 now say that the `TRIPLE_MUTATION_TOKEN` lives only in server-side configuration (HealthyData, the app-api, and the one-shot semantic installation), still never in web code or Git.
- **Documentation:** `docs/testing.md` (six services per stack, the semantic installation, the check command), `docs/todo.md`.

## Affected Archi sources

None.

## Validation

- `pnpm check` (generator check, typecheck, lint, format, depcruise, 156 unit tests): passed.
- The installer was first run by hand against the smoke HealthyData. That run found a bug (the list traversal spread an IRI string into characters, so list nodes after the first were reported missing); it was fixed, and the installation was then verified as current.
- **Smoke:** `pnpm stack:test:down`, `pnpm stack:test:up`, and the smoke suite on a clean stack: the installer inserted 16,368 triples in one batch (19 seconds including verification and audit), and 9 of 9 smoke steps passed against HealthyData `e4bbfa1` (`origin/main`). A second `pnpm stack:test:up` found the assets current and wrote nothing (15 seconds).
- **Preview:** rolled out with `pnpm stack:preview:update` (data kept): the installer inserted 16,368 triples into the preview, `POST /validation/dataset` conforms, and web and app-api are healthy, with HealthyData `e4bbfa1`.

## Limitations and follow-up

- A repeated installation takes about 15 seconds, almost all of it reading the 3,841 rule resources through 39 pages of `POST /triples/subjects/search`. Workset 6 measures the same read for the app-api and chooses how to read the rules there.
- Asset subjects are found through their `rdf:type`. A stale subject whose type triple was removed by hand would not be found; the installation never produces such subjects.
- The profile `demo` gets its example model in iteration 4.
