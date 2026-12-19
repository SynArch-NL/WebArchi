# Commit summary: HealthyData runs from its reference image (#536)

## Scope

HealthyData's issue #150 (its ADR 0010) makes HealthyData's own `Dockerfile` a reference production image: the build, run under `NODE_ENV=production` as the unprivileged user `node` (uid:gid `1000:1000`), without development dependencies, sources, or seed. Until now, WebArchi built HealthyData with a Dockerfile of its own, `infra/docker/healthydata.Dockerfile`, which ran as root, with its own ignore file because HealthyData's `.dockerignore` left the whole working copy out. With the reference image, WebArchi needs neither: the four stacks build HealthyData's image and run it as built.

## Changes

- `infra/docker/docker-compose.test.yml`, `.preview.yml`, `.production.yml`, `.demo.yml`: `healthydata-api` builds `.cache/healthydata` with `dockerfile: Dockerfile`, without build arguments. The image keeps its tag and its revision label. The sidecars `healthydata-api-cert` and `healthydata-db-cert` hand their key files to the image's user (`CERT_OWNER: '1000:1000'`), as the app-api's sidecar already does for the app-api.
- Removed: `infra/docker/healthydata.Dockerfile`, `infra/docker/healthydata.Dockerfile.dockerignore`, and `scripts/lib/healthydata-dockerignore.test.mjs`, which tested that ignore file.
- Removed with them, because nothing reads the Node image any more: `parseDockerfileBaseImage` and the `nodeImage` of the sync state (`scripts/lib/healthydata.mjs`), `DEFAULT_HEALTHYDATA_NODE_IMAGE` and the variable `HEALTHYDATA_NODE_IMAGE` (`scripts/lib/stack-secrets.mjs`, `scripts/stack.mjs`, the CI step "Collect container logs", and their tests). A sync state written before this change still has `nodeImage`; nothing reads it.
- `scripts/lib/healthydata-image.test.mjs` (new): for each of the four compose files, HealthyData is built from the clone with HealthyData's `Dockerfile`, without build arguments and without its own `command`, `entrypoint`, `user`, or `working_dir`, and both of its sidecars set `CERT_OWNER: '1000:1000'`; WebArchi keeps no Dockerfile or ignore file of its own for HealthyData.
- `docs/testing.md` ("HealthyData follows `main`", step 2) and `infra/docker/README.md` (the table of files, a paragraph after it, and two sentences that said WebArchi's image set `NODE_ENV=production`).

## Validation

- **Tests:** `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm docs:check`, `pnpm depcruise`, `pnpm test`, and `pnpm test:performance`, `pnpm generate:check` (with the Archi submodule checked out): passed, `pnpm test` with 5,833 tests (2 skipped) in 388 files. `pnpm docs:check` asked to name the removed Dockerfile in `docs/healthydata-authentication-plan.md`, a record of its time, by the last commit that has it (`61d7d213:infra/docker/healthydata.Dockerfile`).
- **Smoke stack against HealthyData `feat/150-reference-image`** (`WEBARCHI_HEALTHYDATA_REF`, HealthyData pull request #240 at `573dc9b`), in one session from start to teardown (`pnpm stack:session`): `pnpm stack:test:up`; HealthyData's process in its container is `node dist/src/main.js` as uid `1000`, without `src` and without `tsx`; `pnpm smoke:integration`: 169 of 169 smoke steps passed, the revision step against the branch included; `pnpm test:gui`: 224 tests passed (5 skipped) and the 15 that run alone passed; then `pnpm stack:test:down`. #240's own commits after `573dc9b` change HealthyData's tests, CI and documents, not its image; its merge of HealthyData `main` brings #236 (`src/`), which is on HealthyData `main` regardless and which this pull request's CI smoke runs against before the merge.

- **Own review before ready:** one reviewer (correctness, edge cases and security; tests and documentation) and a second who tried to refute every finding. No P0–P2. Fixed: `infra/docker/README.md` said HealthyData runs as root; the `TLS_MODE` comment of the four compose files named WebArchi's image; the stand-in clone of `stack-command.test.mjs` still got a `Dockerfile`; `healthydata-image.test.mjs` also checks that a stack sets no `NODE_ENV` of its own for HealthyData; and the sentence above on the later commits of #240. Refuted: forbidding `build.target` in the test (the build stage has no command of HealthyData's, so the stack fails loudly), a guard for an HealthyData without the reference image (only a readiness run against an old branch reaches it, and fails loudly), and the sentence in ADR 0015, which records its time.

## Known limitations and follow-up

- This change needs HealthyData's reference image on HealthyData `main`. Until HealthyData pull request #240 is merged, its CI builds HealthyData's former `Dockerfile`, which contains no code, and fails; it is marked ready after that merge.
- The preview and the demo get the image at their next update, and the production stack at its next rollout. Their data stay as they are: HealthyData's image seeds nothing, and these stacks never seeded.
