# Commit summary: HealthyData without its mutation token

## Scope

WebArchi's side of HealthyData's pull request #35 (`chore/remove-mutation-token` at `9cf9e21`), which removes the deprecated `TRIPLE_MUTATION_TOKEN` and the header `x-triple-mutation-token`: the header alone now gets `401`, `POST /triples/transaction` loses the header parameter in HealthyData's OpenAPI document, and HealthyData refuses to start when the variable is set (WebArchi's stacks have set none since W4). On branch `chore/healthydata-token-removed` from `main` at `27e5341` (the merge of W4, pull request #27); a draft pull request, merged the same day as HealthyData #35: before it, the contract snapshot differs from HealthyData `main`, whose smoke step would fail. The step "HD removes the deprecated token" of section 5 of the [HealthyData authentication plan](../healthydata-authentication-plan.md).

## Changes

- **Contract:** `pnpm healthydata:contract:update` and `pnpm generate:healthydata-client` against a smoke stack running HealthyData `9cf9e21`: the parameter `x-triple-mutation-token` of `POST /triples/transaction` is gone from the snapshot and the generated types. Nothing else in the contract changed.
- **The app-api** (`apps/app-api/src`): `HEALTHYDATA_MUTATION_TOKEN` is no longer read (`config.ts`, `server.ts`); the client sends no token header and has no `mutationToken` option; `MUTATION_TOKEN_MISSING` and the local refusal of a transaction without token and credential are gone (`healthydata/client.ts`, `models/model-store.ts`).
  - **What a missing credential maps to:** nothing of its own any more. Without a credential, HealthyData answers `401` to every call but `/health`, which the mapping of ADR-0015 already turns into `503 WritesDisabled` on a write, `503 StorageUnavailable` on a read, and HealthyData `down` in `GET /api/health`, naming the variables. An operation reads first, so it answers `StorageUnavailable`; a transaction that is sent without a credential answers `WritesDisabled`. Consistent with ADR-0014 (whose table row now names the refused credential and scope) and ADR-0015.
- **The installer** (`packages/semantic-install`): `HEALTHYDATA_MUTATION_TOKEN` is no longer read, no header is sent, and a replacement needs the installer's credential, which it still checks before calling HealthyData.
- **Tests:** the fakes of HealthyData (`apps/app-api/test/memory-healthydata.ts`, `packages/semantic-install/test/fake-healthydata.ts`) lose the token; without `clients` the app-api's fake leaves authentication out, with them it enforces it. The tests of the token (a header sent, a wrong token, a missing token, HealthyData before its phase 1) are removed or turned into their credential equivalents: a transaction without a credential gets `401`; an app-api without a credential answers `StorageUnavailable` for a delete; no call sends `x-triple-mutation-token`; a leftover `HEALTHYDATA_MUTATION_TOKEN` reaches neither the app-api's configuration nor the installer's arguments. `packages/healthydata-client/test/api.test.ts` no longer passes the header.
- **Documentation:** `AGENTS.md` and development agreements §2 (HealthyData has no token any more), ADR-0014 (the error table, the token paragraph as superseded), ADR-0015 (status, the credential as the only one, errors without a credential, consequences), `docs/testing.md` (the clients, the storage measurement, the app-api's variables), `infra/docker/README.md`, the compose comments, the plan (a section "The removal of the token" after W4, and section 5), `docs/todo.md`. The historical iteration descriptions of the development plan and earlier commit summaries keep their context.
- `.cache/preview-mutation-token`: no script reads or writes it since W4; an existing file in the preview's `.cache/` stays untouched and may be deleted by hand (`docs/testing.md`).

No Archi source was ported.

## Validation

HealthyData `chore/remove-mutation-token` at `9cf9e21` (HealthyData pull request #35) for all stack work, through `WEBARCHI_HEALTHYDATA_REF=chore/remove-mutation-token`; results against a branch say nothing about WebArchi's `main` (`docs/testing.md`).

- Under the machine's smoke lock: a clean smoke stack with this branch's code came up with HealthyData `9cf9e21` (without `TRIPLE_MUTATION_TOKEN`, which it would refuse); the contract snapshot and the types were regenerated from it.
- `pnpm check` under the smoke lock before this commit.
- The full smoke and GUI suites ran on this commit against HealthyData `9cf9e21`; their results are in `commit-summary-healthydata-token-removed-run.md`.

## Rollout and limitations

- **Merge order:** after HealthyData #35, the same day; CI then runs against HealthyData `main` with the token removed.
- **The preview** (not touched; after the user's approval, on the merge day): a plain `pnpm stack:preview:update`, which moves HealthyData to `main` without the token and rebuilds the app-api and the installer without their token support. The preview sets no token since W4, so HealthyData starts. The dataset fingerprint before and after must be equal, both over `https` with the preview's root and the scripts' credential:

  ```bash
  node --input-type=module -e "const { datasetFingerprint } = await import('./tests/integration/read-smoke.mjs'); const { healthyDataAccess, trustStackRoot } = await import('./scripts/lib/healthydata-access.mjs'); const hd = healthyDataAccess('preview'); trustStackRoot(hd); console.log(JSON.stringify(await datasetFingerprint(hd.url, { authorization: hd.authorization() })))"
  ```

  Then `pnpm healthydata:check`, the containers healthy, `GET /api/health` with HealthyData `up`, and a model opened in the GUI on `5273`.
- **Way back:** none without pinning HealthyData (`AGENTS.md`): an earlier WebArchi would still work against HealthyData without the token, as no stack sets one, but its contract step would fail.
