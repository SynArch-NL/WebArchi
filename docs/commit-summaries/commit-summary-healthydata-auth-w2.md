# Commit summary: HealthyData authentication W2, the clients in both stacks

## Scope

Workset W2 `healthydata-auth-stacks` of [healthydata-authentication-plan.md](../healthydata-authentication-plan.md), on branch `feat/healthydata-auth-clients` after W1: both Docker stacks give HealthyData its clients (`AUTH_CLIENTS`) and `TLS_MODE`, and the app-api and the installer their credentials, so that HealthyData's phase 1, which refuses to start without clients under `NODE_ENV=production`, can run in WebArchi's stacks the day it merges. HealthyData `main` ignores the new variables and headers. The preview was not touched; its rollout is below, for the user's approval.

## Changes

- **`scripts/lib/healthydata-clients.mjs`** (new): the clients of decision 6.1 with their scopes (`webarchi-app-api` without `shapes:write` and `validation:audit`; `webarchi-installer` and `webarchi-smoke` with all six); the smoke stack's fixed, non-secret secrets; `hashSecret` (lowercase hex SHA-256 of the UTF-8 bytes, as HealthyData hashes); `generateSecret` (32 random bytes, base64url, 43 characters); `authClients` (HealthyData's `AUTH_CLIENTS`, one to four hashes per client); the preview's secrets in `.cache/preview-healthydata-clients.json` (mode `0600`, written atomically, a missing client completed, a damaged file refused without showing its content); `addPreviewSecret` and `retireOldPreviewSecrets` for the rotation.
- **`docker-compose.test.yml`:** HealthyData gets `AUTH_CLIENTS` with the hashes of the three fixed secrets (a folded JSON scalar, one client per line) and `TLS_MODE: required`; the installer `HEALTHYDATA_INSTALL_CLIENT_ID`/`_SECRET`; the app-api `HEALTHYDATA_CLIENT_ID`/`_SECRET`. The scripts' secret is not in the stack.
- **`docker-compose.preview.yml`:** the same variables from `WEBARCHI_AUTH_CLIENTS`, `WEBARCHI_APP_API_CLIENT_SECRET` and `WEBARCHI_INSTALLER_CLIENT_SECRET` (`${…:?}`), and `TLS_MODE: required`.
- **`scripts/stack.mjs`:** the preview's compose environment gets the three variables from the generated file (created at the first call); new action `preview rotate-client <client-id>` (`pnpm stack:preview:rotate-client`): a new secret next to the old, the usual update (HealthyData accepts both hashes, the caller gets the new secret), then the old secret removed and HealthyData alone recreated (`up --detach --wait --no-build --no-deps healthydata-api`). The preview's guard against `WEBARCHI_HEALTHYDATA_REF` covers the rotation too.
- **Documentation:** `infra/docker/README.md` (new section "HealthyData's clients": the table, what each stack passes, the file, the rotation, inspecting); `docs/testing.md` (the clients with the smoke secrets, the installer CLI from the host with a credential and the root, the preview's new file, CI); development agreements §2 and `AGENTS.md` (client secrets stay on the server like the mutation token, with the smoke stack's fixed values as the exception: a rule change of the agent instructions, called out in the pull request); the plan's W2 section ("Built"); `docs/todo.md`.

## Deviations from the plan, and why

- **`TLS_MODE: required` is written down** although it is HealthyData's default: the contract makes both `AUTH_CLIENTS` and the `TLS_*` variables preconditions of phase 1 in production, and the stacks name what they rely on.
- **The preview gets the scripts' client `webarchi-smoke` as well.** The plan says "the three secrets"; the third is used by the operator's scripts on the host, such as the dataset fingerprint of a preview update, which needs a credential once HealthyData enforces them.
- **`rotate-client` takes both steps of a rotation in one command**, instead of leaving "remove the old hash" to a second command; an interrupted rotation leaves two secrets, which HealthyData accepts, and the next rotation finishes with one.
- **CI is unchanged:** the smoke stack's values are literals in its compose file, so no step needs a new variable and no repository secret is added.

No Archi source was ported.

## Validation

- `scripts/lib/healthydata-clients.test.mjs` (14 tests): the scopes of decision 6.1; IDs and smoke secrets accepted by `ClientCredential`; the hash against the SHA-256 vectors of `abc` and of `é` in UTF-8; generated secrets (43 base64url characters, 32 bytes, unique); `AUTH_CLIENTS` with every hash and no secret; refusals for no or five secrets; **the smoke compose file against the module** (`AUTH_CLIENTS` equal to the hashes of the fixed secrets, the app-api's and installer's IDs and secrets, the scripts' secret absent); `TLS_MODE: required` in both stacks; the preview compose file taking the variables and holding no smoke secret; the preview's file (created once with mode `0600`, stable, completed for a new client, rotation in two steps, unknown client and a fifth secret refused, damaged files refused without their content).
- Static: `docker compose config` of both files: the smoke stack's `AUTH_CLIENTS` parses as JSON with the three clients; the preview's resolves with the variables and refuses to render without them. A simulation of the preview's environment (the module's functions on a temporary cache, `docker compose config` of the preview file, no container started) showed HealthyData accepting the app-api's and the installer's secrets, and both the old and the new hash during a rotation.
- The smoke stack with these compose files ran with W1 to W3 together, on HealthyData `main` `988a33b`: see `commit-summary-healthydata-auth-w3.md`.
- Not done: `rotate-client` against the running preview (the preview is not touched before the user's approval); a run against HealthyData's phase 1 (its branch `feat/auth-phase-1` is not pushed yet).

## Preview rollout (after the user's approval)

The preview was not touched. The update is conservative: PostgreSQL's and the CA's volumes are kept, and HealthyData, the installer, the app-api and the web are recreated, as on every update. It also moves the preview's HealthyData from `c4ecffd` to the current `main` (`988a33b`, HealthyData's phase 0, which changes no API code). From the repository root on the merged `main`, with nothing else running against the preview:

1. `git status` clean; the preview keeps its profile `demo` (`.cache/preview-install-profile`).
2. Fingerprint before, with the helper of W3 (no credential is sent yet, as the preview has no secrets file):

   ```bash
   node --input-type=module -e "const { datasetFingerprint } = await import('./tests/integration/read-smoke.mjs'); const { healthyDataAccess } = await import('./scripts/lib/healthydata-access.mjs'); const hd = healthyDataAccess('preview'); console.log(JSON.stringify(await datasetFingerprint(hd.url, { authorization: hd.authorization() })))"
   curl -s http://localhost:3200/api/models
   ```

3. `pnpm stack:preview:update`. It generates `.cache/preview-healthydata-clients.json`, gives HealthyData `AUTH_CLIENTS` (ignored until its phase 1) and the app-api and the installer their secrets; the installer finds nothing to do.
4. Fingerprint after (step 2 again; now with the scripts' credential, which HealthyData `main` ignores): it must equal the one before. Then `pnpm healthydata:check`, `docker ps --filter label=com.docker.compose.project=webarchi-preview` (all healthy), `docker exec webarchi-preview-healthydata-api-1 printenv TLS_MODE` (`required`) and `AUTH_CLIENTS` (three clients, hashes only), `curl -s http://localhost:3200/api/health` (`ok`, HealthyData `up`), and a model opened in the GUI on `5273`.
5. Keep `.cache/preview-healthydata-clients.json` with the preview's volumes and the other `.cache/preview-*` files, outside Git; never paste it.

Way back: check out the earlier `main` and run `pnpm stack:preview:update`; the services lose the variables, and the file stays unused.

## Known limitations and follow-up

- The URLs and health checks stay on `http` until HealthyData's phase 1 serves TLS (W4, the same day).
- The bearer secrets are the credential until HealthyData's phase 1b (W5, client certificates); `AUTH_CLIENTS` and the secrets move to `.env` files with `${VAR:?}` in W6.
- The secrets are visible to whoever can run `docker inspect` on this machine, as the mutation token is.
