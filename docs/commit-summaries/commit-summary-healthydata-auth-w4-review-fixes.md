# Commit summary: HealthyData authentication W4, review fixes

## Scope

The fixes of the Claude review of pull request #27 (W4 `healthydata-auth-contract`, on `99e0186`), on branch `feat/healthydata-auth-contract`. The review was done by hand (the code-review skill would have run in another repository) and posted as a pull request review. It found no correctness bug in the code; its three findings concern the documentation.

## Changes

1. **The preview rollout after W4** (finding 1). W2's rollout steps (`commit-summary-healthydata-auth-w2.md`) read the preview through `healthyDataAccess('preview')`, which W4 moves to `https://localhost:3010` without trusting the preview's root in the one-liner, while the preview's HealthyData still serves plain HTTP before its update. The steps below replace W2's for the rollout of W2 and W4 together; `docs/todo.md` points to them.
2. **Who decided what about the token** (finding 2): the user decided that the app-api stops sending it and left the installer open; dropping it from the installer and from HealthyData's configuration is the agent's choice that follows from it. Corrected in the plan's W4 section, ADR-0015, `docs/todo.md` and `commit-summary-healthydata-auth-w4.md` (factually imprecise there).
3. **Where HealthyData honours the token** (finding 3): only on `POST /triples/transaction`, not on "any request". Corrected in `AGENTS.md`, development agreements §2, `docs/testing.md`, `infra/docker/README.md` and the comment in `apps/app-api/src/config.ts`.

Not fixed, noted in the review: `.claude/launch.json` starts `pnpm dev` without the smoke stack's root and the app-api's credential; `docs/testing.md` documents both, and `commit-summary-healthydata-auth-w4.md` lists it as a limitation.

No Archi source was ported.

## Preview rollout of W2 and W4 (after the user's approval)

The preview is not touched before the user's approval. Precondition: #25 and #27 merged, HealthyData #34 merged (its `main` is phase 1). The update keeps PostgreSQL's and the CA's volumes and recreates HealthyData, the installer, the app-api and the web, as every update does; HealthyData's phase 1 changes no schema. From the repository root on the merged `main`, with nothing else running against the preview:

1. `git status` clean; the preview keeps its profile `demo` (`.cache/preview-install-profile`).
2. Fingerprint **before**, while the preview's HealthyData still serves plain HTTP and needs no credential:

   ```bash
   node --input-type=module -e "const { datasetFingerprint } = await import('./tests/integration/read-smoke.mjs'); console.log(JSON.stringify(await datasetFingerprint('http://localhost:3010')))"
   curl -s http://localhost:3200/api/models
   ```

3. `pnpm stack:preview:update`. It moves HealthyData to `main` (phase 1, `https`), generates `.cache/preview-healthydata-clients.json` if W2 was not rolled out yet, gives HealthyData `AUTH_CLIENTS` and no mutation token, and the app-api and the installer their secrets and the `https` URL; the installer finds nothing to do.
4. Fingerprint **after**, over `https` with the preview's root and the scripts' credential; it must equal the one before:

   ```bash
   node --input-type=module -e "const { datasetFingerprint } = await import('./tests/integration/read-smoke.mjs'); const { healthyDataAccess, trustStackRoot } = await import('./scripts/lib/healthydata-access.mjs'); const hd = healthyDataAccess('preview'); trustStackRoot(hd); console.log(JSON.stringify(await datasetFingerprint(hd.url, { authorization: hd.authorization() })))"
   ```

   Then `pnpm healthydata:check`; `docker ps --filter label=com.docker.compose.project=webarchi-preview` (all healthy); `curl --cacert .cache/pki/preview/root_ca.crt https://localhost:3010/health` (`authentication.mode: enforced`, `tls.mode: required`); `docker exec webarchi-preview-healthydata-api-1 printenv TRIPLE_MUTATION_TOKEN` (empty); `curl -s http://localhost:3200/api/health` (`ok`, HealthyData `up`); and a model opened in the GUI on `5273`.
5. Keep `.cache/preview-mutation-token` until the rollout is confirmed; afterwards it may be deleted.

Way back: there is no plain one once HealthyData's `main` is phase 1, because the stack script always follows HealthyData `main`, and an earlier WebArchi `main` speaks `http` to it. Going back means pinning HealthyData to an earlier commit, which needs the user's approval (`AGENTS.md`); that earlier image needs the token of `.cache/preview-mutation-token` again.

## Validation

- The texts checked against HealthyData `06a295b` (`@AcceptsMutationToken()` only on `TripleTransactionController.execute`) and against `scripts/lib/healthydata-access.mjs` (`healthyDataAccess('preview')`, `trustStackRoot`) and `tests/integration/read-smoke.mjs` (`datasetFingerprint(url, { authorization })`). The two one-liners were not run against the preview, which stays untouched until the user's approval.
- `pnpm check` under the machine's smoke lock (the change touches only documentation and one code comment): generators, typecheck, lint, formatting and architecture rules green; `pnpm test` 2,295 of 2,296, with one failure in web code that this branch does not touch (`apps/web/test/importModel.test.tsx`, a status log checkbox not found in time), while the pull request's CI checks job ran on the same machine without the lock. The CI job failed the same way in another timing test (`apps/app-api/test/healthydata-client.test.ts`, "gives both calls of the probe one deadline", 5 s timeout). Both files then passed three times in a row under the lock (35/35 each time), and `pnpm test:performance` 10/10; `pnpm check` had been green in full on `a605148` (190 files, 2,296 tests). Recorded as timing-sensitive tests under concurrent load, as in W3.
- No stack run: no behaviour changed since the readiness run on `a605148` (`commit-summary-healthydata-auth-w4-readiness.md`, HealthyData `feat/auth-phase-1` at `06a295b`).

## Known limitations and follow-up

As in `commit-summary-healthydata-auth-w4.md`.
