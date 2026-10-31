# Commit summary: iteration 20, pull request A, the review's fixes

## Scope

The independent review of pull request [#43](https://github.com/SynArch-NL/WebArchi/pull/43) (`iteration20`, worksets 1 and 2: the plan, ADR-0016, the web over HTTPS), run with the code review skill at a high effort on 2026-10-30 and posted as the pull request review "Claude review" with fifteen inline comments, each finding refuted or confirmed by the skill's verification before it was posted. Every finding was checked again against the code here; fourteen are fixed in this commit, one is not fixed with its reason below. Every inline comment gets a reply that names this commit and what changed, and the fixed threads are resolved.

## The findings and their outcome

1. **lego's state is shared across ACME servers**, so a rehearsal against the staging CA left a staging certificate that production would renew for sixty days without an error (`acme-issue-and-renew.sh`). **Fixed:** lego's `--path` is a folder per ACME server (`/acme/lego/<server host>_directory`), so a switch of server starts with `lego run`; a new test case covers the staging-to-production switch.
2. **`X-Forwarded-Host` passed through** from the client while the app-api trusts nginx, making `request.host` client-controlled (`nginx.conf`). **Fixed:** `proxy_set_header X-Forwarded-Host $host` overwrites it, as `X-Forwarded-For` and `-Proto` are.
3. **The instruction to the user named only `DESEC_TOKEN=`**, while the file also needs `ACME_EMAIL=` (`docs/todo.md`). **Fixed:** the todo names both lines and the optional `ACME_SERVER=staging`.
4. **The sidecar test leaked two `sleep 86400` processes per run**, and a failed assertion left the sidecar running (`acme-sidecar.test.mjs`). **Fixed:** the script's `stop` ends its sleeper and waits for it before exiting, as `issue-and-renew.sh` does; the test stops the sidecar in a `finally` and checks that no sleeper remains; the ten orphans on this machine were ended.
5. **A failed `nginx -s reload` was never retried** until the next certificate change (`web-entrypoint.sh`). **Fixed:** the watcher remembers the file's time only after a reload nginx took, and tries again at the next check otherwise.
6. **The commit summary described a PID-namespace reload that the code no longer has** (`commit-summary-iteration20-https.md`). **Fixed:** the lines on `pid: service:web`, `RELOAD_PROCESS`, the SIGHUP from the ACME hook, and the "proven" namespace reload are replaced by the watcher as built.
7. **A stale comment in `apps/web/Dockerfile`** on the PID namespace. **Fixed.**
8. **`tests/gui/global-setup.ts` re-implements `trustStackRoot`** of `scripts/lib/healthydata-access.mjs`. **Not fixed, with the reason:** the GUI tests are a type-checked TypeScript package that imports no untyped `.mjs` module of `scripts/lib`; importing it would need `allowJs` or a declaration file for the one call, more than the twelve lines it replaces. The copy does what the GUI tests need (the root, or a clear error); the PEM check and the Node-version guard of the original concern the scripts' broader use. Recorded here so that a later change that gives `scripts/lib` types can remove the copy.
9. **No test of the Fastify wiring of `trustProxy`** (`app.ts`). **Fixed:** `apps/app-api/test/trust-proxy.test.ts` checks `initialConfig.trustProxy` and, with a test-only route, that a request from the trusted address takes the client's address and host from the forwarded headers, and that another address or an app-api without the setting keeps the socket's address and the Host header.
10. **The whole `net-web` subnet was trusted**, which includes `web-acme` and the network's gateway, through which the host's requests to the published port arrive (both compose files). **Fixed:** the web gets a fixed address on `net-web` (`10.231.17.10`, `10.231.18.10`), and `WEBARCHI_APP_API_TRUST_PROXY` names that address alone.
11. **lego's account key lived in the web's certificate volume**, readable by the nginx container (`docker-compose.preview.yml`). **Fixed:** the ACME sidecar keeps its state in its own volume `web_acme_state`, mounted at `/acme` by the sidecar alone; only `tls.crt` and `tls.key` land in `web_certs`. The test checks that nothing of lego's is written into the certificate folder.
12. **A malformed credentials file stopped `stop` and `down` too** (`preview-web.mjs`). **Fixed:** an action that does not start the stack runs with empty variables and a warning; a start names the file and the line.
13. **The todo's preview address was still `http://<machine-ip>:5273`.** **Fixed:** the DNS name, with the note that it holds once pull request A is merged and rolled out.
14. **The plan claimed OCSP stapling for the preview**, which `nginx.conf` does not have. **Fixed in the plan:** no stapling; Let's Encrypt ended its OCSP service in 2025 and a private CA has none.
15. **`scripts/stack.mjs` named `https://localhost:5273` first** for the preview, which its certificate does not cover. **Fixed:** the DNS name is named first, `localhost` second with the note that it warns.

## Changes

See the outcomes above: `infra/docker/pki/acme-issue-and-renew.sh`, `infra/docker/web-entrypoint.sh`, `apps/web/nginx.conf`, `apps/web/Dockerfile`, both compose files (the web's fixed address, the trusted address, the `web_acme_state` volume), `scripts/lib/preview-web.mjs` and its test, `scripts/lib/acme-sidecar.test.mjs`, `scripts/stack.mjs`, the new `apps/app-api/test/trust-proxy.test.ts`, `docs/todo.md`, `docs/end-user-authentication-plan.md`, `docs/testing.md`, `infra/docker/README.md`, and `commit-summary-iteration20-https.md`.

## Archi sources

None.

## Validation

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm depcruise`: clean. `pnpm test`: 207 files, 2450 tests, of which one web component test (`views.test.tsx`, "Select in Model Tree") exceeded its 5 s timeout while the smoke stack's images were building alongside, and passed alone with its 57 siblings; the rest passed, the new `trust-proxy.test.ts` (the forwarded headers taken from the trusted address only) and the extended `acme-sidecar.test.mjs` (lego's state per ACME server, the staging-to-production switch, nothing left behind after the stop) and `preview-web.test.mjs` (a malformed file on an action that does not start the stack) included. `pnpm test:performance`: 10 passed.
- **The smoke stack** on HealthyData `main` `7a96e79`, clean (`pnpm stack:test:down`, `up`): the web at its fixed address `10.231.17.10` on `net-web`, `/certs` holding `tls.crt`, `tls.key`, and the sidecar's `root_ca.crt` and nothing of lego's; the smoke suite 116 of 116 steps; a request with forged `X-Forwarded-Host` and `X-Forwarded-For` through nginx answered as any other (nginx overwrites both, which `trust-proxy.test.ts` shows the app-api then takes). The ten orphaned `sleep 86400` processes of the earlier test runs were ended; the test run left none.
- Not performed: the GUI tests after these fixes (the web's entrypoint, nginx's forwarded host, and the compose files changed; CI runs them on the pull request), and the preview's ACME issuance (the user's DNS records).

## Known limitations and follow-up

- Finding 8 stays as described: the copy of the trust logic in the GUI tests' global setup.
- The preview's ACME issuance remains untested against Let's Encrypt until the user's DNS records exist; the rehearsal with `ACME_SERVER=staging` now leaves production a clean start, which was the point of finding 1.
