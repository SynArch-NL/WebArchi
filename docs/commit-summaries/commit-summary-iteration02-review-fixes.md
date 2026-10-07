# Commit summary: iteration 2, review fixes for pull request #3

## Scope

The fixes for the review of pull request #3 (iteration 2), done by Claude under the review rule in `AGENTS.md`. The user asked to fix all fifteen findings as proposed. All fifteen are fixed; for finding 10 (two hand-written HealthyData clients), the agreed fix aligns the documentation, and the consolidation into one generated client is planned for iteration 5.

## Findings and fixes

| # | Finding | Fix |
| --- | --- | --- |
| 1 | The installer's HealthyData client parsed the body as JSON before checking the HTTP status, so a non-JSON error page hid the status | Status first; error bodies are parsed only if they are JSON; a successful answer without JSON is a `HealthyDataError` too |
| 2 | Without the RDF term type, the client guessed with OneDB type names (`uri`) that HealthyData does not use, so IRIs would have been read as literals and all assets replaced | A triple without term type is now an error; a literal without datatype is `xsd:string` (RDF 1.1) |
| 3 | An exception in the `onLoaded` callback left the metamodel cache permanently rejected while the status said `loaded` | Callbacks run in `try`/`catch` and can no longer affect loading, the cache, or the retries |
| 4 | The app-api healthcheck waited for a loaded metamodel, so a metamodel problem kept the web service from starting | The healthcheck checks liveness again; `scripts/stack.mjs` (new helper `scripts/lib/app-api-readiness.mjs`) waits up to 2 minutes for the metamodel and warns, and the smoke suite waits in its own step |
| 5 | The installer read the installed state with a subject search with metadata, about 13 seconds for the rules | Subjects of a fixed shape (the relationship rules) are read without metadata, with the object kind per predicate: a repeated installation now takes about 3 seconds instead of 15; the app-api reads the rules the same way (one subject search instead of three predicate scans) |
| 6 | The assets were parsed and skolemized again for every state read | `profileTriples` parses each profile once per process |
| 7 | `GET /api/metamodel` ran the whole load on a cache miss, against "GET routes … do no heavy computation" | The route only serves the loaded metamodel (`current()`); until then it answers `503` with `MetamodelLoading` or the code of the last failure, and `Retry-After: 5`; the background loader does the work |
| 8 | `crypto.randomUUID` only exists in secure browser contexts | `createArchiId` falls back to a version 4 UUID from `crypto.getRandomValues` (`uuidFromRandomBytes`) |
| 9 | The installer hard-coded the namespaces | New `VOCABULARY_BASE` in `@webarchi/core`, from which `AM_NAMESPACE`, `MDL_NAMESPACE`, and `SHAPES_NAMESPACE` are derived; the installer uses it and `amIri`, and `@webarchi/core` is now a runtime dependency of the installer (its image copies the core sources) |
| 10 | Two hand-written HealthyData clients, while the documentation said the client is generated | Development agreements §5 and technology-choices §5 now describe the two interim clients and the generated client of iteration 5, which replaces both |
| 11 | Most mismatch paths of the metamodel loader were untested | Tests for a missing concept class, a missing or double key letter, a key letter on an unknown class, two rules for one pair, a rule without keys, a missing value-list value, and a viewpoint with an unknown concept |
| 12 | `--profile` without a value fell back silently, and the CLI was untested | Argument parsing moved to `src/cli-args.ts` with tests: `--profile` needs a value; unknown commands, arguments, and profiles are errors |
| 13 | The 503 route tests built a Fastify app per test, against `docs/testing.md` | One app per file with an exchangeable metamodel service behind it |
| 14 | The generator did not check that `am:` property names are unique | Two concept classes that would declare the same property now fail the generator, with a hint to `PROPERTY_NAMES` |
| 15 | The Turtle string escaper missed control characters other than `\n`, `\r`, and `\t` | All control characters are escaped (`\b`, `\f`, otherwise `\uXXXX`) |

## Main changes

- **`packages/core`:** `VOCABULARY_BASE`; `uuidFromRandomBytes` and `randomUuid` in `ids.ts`, with tests.
- **`packages/semantic-install`:** `healthydata.ts` (status before JSON, required term type, reading without metadata through an `ObjectKind`), `install.ts` (namespaces from core, fixed-shape types, parallel reads), `triples.ts` (cached profile triples), new `cli-args.ts`; tests in `test/healthydata.test.ts`.
- **`apps/app-api`:** `metamodel/service.ts` (`current()`, failure code in the status, safe callbacks), `routes/metamodel.ts` (cache only, `503` with `Retry-After`), `routes/health.ts` (`code` in the metamodel status), `metamodel/installed-metamodel.ts` (rules through one subject search); tests restructured and extended (`metamodel.test.ts`, `metamodel-service.test.ts`).
- **Stacks:** the app-api healthcheck checks liveness again; `scripts/stack.mjs` reports readiness; `STACKS` know the app-api URL; the installer image installs `@webarchi/core` with it.
- **Generator:** `str` and `languageProperties` exported and fixed, with tests; the generated files are unchanged.
- **Smoke suite:** a step that waits for the loaded metamodel; the metamodel step reports its duration.
- **Documentation:** development agreements §5, technology-choices §5, `docs/testing.md` (installation times, readiness), `docs/development-plan.md` (iteration 2 result), `docs/todo.md`.

## Affected Archi sources

`UUIDFactory.createID` stays the reference of `createArchiId`; the fallback for browsers is a deviation, noted in the header of `ids.ts`.

## Validation

- `pnpm check` (generator check, typecheck, lint, format, depcruise, 201 unit tests): passed during the work, but the run just before the commit had one timeout under machine load in `packages/semantic-install/test/vocabulary.test.ts`. A shell pipe hid its exit code, so this commit was pushed anyway; the next commit (`commit-summary-iteration02-test-index.md`) makes that test fast.
- **Smoke:** on a clean smoke stack, 11 of 11 smoke steps passed against HealthyData `e4bbfa1` (`origin/main`). The installer inserted the 16,368 asset triples in 8 seconds (19 before), and the app-api loaded the metamodel in 1.1 seconds (6 to 9 before), before the stack script finished.
- **Preview:** rolled out with `pnpm stack:preview:update` (data kept): the installer found the assets current in 4 seconds (15 before), the app-api loaded the metamodel in 0.8 seconds and reports `ok`, and `GET /api/metamodel` through the web proxy answers 200.

## Limitations and follow-up

- The two HealthyData clients remain until the generated client of iteration 5 replaces them.
- Subjects of a fixed shape are read without metadata; a rule triple with an unexpected predicate would be read as an IRI and reported as stale, which is the intended outcome.
