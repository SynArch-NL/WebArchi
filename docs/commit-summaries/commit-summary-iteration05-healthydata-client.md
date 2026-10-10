# Commit summary: iteration 5, the generated HealthyData client

## Scope

Workset 3 of iteration 5: `packages/healthydata-client`, a typed client of the HealthyData API generated from its OpenAPI contract, as the technology choices decided. The workset also adds the contract check that shows when HealthyData `main` changes that contract. The two hand-written clients (the app-api's and the semantic installation's) now build on it.

## Main changes

- **`packages/healthydata-client` (new, server-side only):**
  - `openapi/healthydata.openapi.json`: the snapshot of HealthyData's OpenAPI document, without its prose (descriptions, summaries, examples, which are in Dutch) and with object keys in a fixed order;
  - `src/generated/healthydata-api.ts`: the types generated from the snapshot with `openapi-typescript` 7.13;
  - `src/api.ts`:
    - `createHealthyDataApi`, the typed client over `openapi-fetch` 0.17;
    - `send`, one call with a time limit, where every failure becomes a `HealthyDataError`: a network error or timeout, an error status with HealthyData's message, reason code, and SHACL violations, or a response that is not JSON;
    - `allPages`, which follows HealthyData's cursor;
  - `src/untyped.ts`: hand-written types for the responses that HealthyData's OpenAPI leaves without a schema (the validation capabilities, the triple transaction, and the dataset audit);
  - tests for the URL under a base path, the error kinds, and paging.
- **Generators and checks:**
  - `scripts/lib/healthydata-openapi.mjs`: the contract of a document without its prose (a property called `description` stays), the snapshot file, the generated types, and a comparison that names the paths and schemas that differ. It has tests.
  - `scripts/generate-healthydata-client.mjs` (`pnpm generate:healthydata-client`): `pnpm generate:check` now also checks the generated types against the snapshot.
  - `scripts/healthydata-contract.mjs` (`pnpm healthydata:contract` and `pnpm healthydata:contract:update`): compares the snapshot with the OpenAPI of a running HealthyData (the smoke stack by default), or updates it.
  - A new smoke step, "HealthyData's contract equals the snapshot of the generated client". It runs in CI and in the daily run against HealthyData `main`.
- **The app-api** (`apps/app-api/src/healthydata/client.ts`):
  - its generic client keeps its interface but calls HealthyData through the typed API;
  - `HealthyDataError` now comes from the package;
  - a batch is serialised once, to check its size against the body limit and to send exactly that (`bodySerializer`);
  - the probe of `/health` no longer reads the body of a healthy answer;
  - the tests read the method and body from the `Request` that `openapi-fetch` passes to `fetch`.
- **The semantic installation** (`packages/semantic-install/src/healthydata.ts`):
  - its client keeps its class and methods, and calls HealthyData through the typed API;
  - the mutation token goes in the typed header parameter of `POST /triples/transaction`;
  - its test fake of HealthyData accepts a `Request`;
  - an error message now quotes HealthyData's message without JSON quotes, and its test follows that.
- **Docker:** the images of the app-api and the semantic installation copy the new package.
- **Rules:**
  - dependency-cruiser forbids the web from importing the HealthyData client;
  - ESLint allows index signatures in the generated types only.
- **Documentation:**
  - `docs/technology-choices.md`: the HealthyData client is now in place;
  - development agreements §5: the package and how its snapshot follows HealthyData `main`; §9: the contract check;
  - `docs/testing.md`: the generated code, how to follow a contract change, the untyped responses, and the new smoke step.
- `docs/todo.md`: workset 3 is done, and workset 4 is next.

## Validation

All stack tests use HealthyData `main` `a896b3c` (`pnpm healthydata:check`: OK).

- `pnpm check`: exit 0 (618 unit and contract tests, plus the performance budgets). It includes `pnpm generate:check` for both generators and the architecture rules.
- `pnpm healthydata:contract` against the smoke stack: the contract equals the snapshot.
- The snapshot and the generated types contain no Dutch, checked by searching them for common Dutch words.
- **Smoke suite** on a clean smoke stack, with both images built on the new client: `pnpm smoke:integration` passes all 24 steps.
  - The installation of the profile `demo` and every import, export, and round trip ran through the generated client.
  - The import of Archisurance took 3.4 s in this run, against 1.6–2.5 s in earlier runs. That is the first write after the start of HealthyData, which validates in full.
- **Preview:** `pnpm stack:preview:update` after the commit, so that the app-api and the installation of the preview run on the new client. The data and the install variant are kept.

## Limitations and follow-up

- **Responses without a schema in HealthyData's OpenAPI:** the validation capabilities, the triple transaction, and the dataset audit. Their types are written by hand, and the contract check does not cover them. Response schemas for those routes in HealthyData would close the gap. That is a HealthyData change, which needs the user's approval.
- **Peer dependency:** `openapi-typescript` 7.13 declares TypeScript 5 as a peer, while the repository uses TypeScript 6. Generation works, and `pnpm install` warns about the peer.
