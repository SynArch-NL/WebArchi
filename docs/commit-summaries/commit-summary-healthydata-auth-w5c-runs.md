# Commit summary: HealthyData authentication W5c, the CA probe fixed, and the stack runs

## Scope

The stack runs of W5c (`commit-summary-healthydata-auth-w5c.md`, commit `a0ba0bb` on `feat/healthydata-client-certificates`) against HealthyData's phase 1b.2 and against HealthyData `main`, and the one fix they called for: the smoke step that asks the CA for names outside its policy reached the CA without its URL.

## Changes

- **Fix:** `requestCertificate` in `scripts/lib/healthydata-certificates.mjs` ran `step ca certificate` in `smoke-cert` with `STEPPATH=/tmp/step`, expecting the configuration that the sidecar's `step ca bootstrap` wrote there; `step` found none and refused before asking the CA (`flag '--ca-url' is required unless the '--token' flag is provided`), so the step failed against both HealthyData branches. It now passes `--ca-url https://ca.webarchi-<stack>.test:9000` and `--root /certs/root_ca.crt` (the root of `smoke-cert`'s own volume) explicitly and depends on no state of the sidecar. The stack's domain comes from one helper, `stackDomain`.
- `docs/commit-summaries/commit-summary-healthydata-auth-w5c-runs.md` (this file).

No Archi source was ported.

## Validation

Under the machine's smoke lock, on clean smoke stacks (`pnpm stack:test:down` first), 2026-10-24. HealthyData `feat/client-certificates` at `4e19c1b` (its pull request #39) through `WEBARCHI_HEALTHYDATA_REF`, and HealthyData `main` at `bf0929c` (without 1b.2). Results against a HealthyData branch say nothing about WebArchi's `main` (`docs/testing.md`).

**Run 1, W5c at `a0ba0bb` (clean working tree, the app-api reported `a0ba0bb`), 11:04 to 11:56 UTC:**

- `pnpm check`: green; 194 test files with 2,354 tests, and the 10 performance tests. An earlier attempt of `a0ba0bb`'s content failed on lint (`no-control-regex`: Prettier had moved the regular expression of `parseAuditLines` away from its `eslint-disable-next-line`), fixed before the commit.
- **Against `feat/client-certificates`:** every service healthy, `smoke-cert` included; HealthyData runs `origin/feat/client-certificates (4e19c1b)`; `scripts/stack.mjs` exported `webarchi-smoke.crt` (CN `webarchi-smoke`, SAN `webarchi-smoke.webarchi-smoke.test`, 24 hours) and its key with mode `0600`.
  - `/health`: `authentication.mode: enforced`, `tls.mode: required`, `tls.clientCertificates: optional`, `database.ssl.mode: verify-full`; HealthyData's environment `TLS_CLIENT_CERT=optional`, `TLS_CLIENT_CA_FILE=/certs/root_ca.crt`.
  - The CA's `config/ca.json` holds `authority.policy.x509.allow` with the six CNs and nine DNS names of the stack, and its log the entrypoint's line `ca-entrypoint: X.509 policy allows CN [...] and DNS [...]`. The sidecars' certificates: `webarchi-app-api` with `webarchi-app-api.webarchi-smoke.test`, `webarchi-installer` with `webarchi-installer.webarchi-smoke.test`, `webarchi-smoke` with `webarchi-smoke.webarchi-smoke.test`, `onedb` (HealthyData's and the schema service's) with `onedb.webarchi-smoke.test`, and the two server certificates with their names.
  - `curl` with the exported certificate alone: `200` on `GET /triples?limit=1`; without anything: `401`.
  - `pnpm smoke:integration`: 106/107; the new step of the CA's policy failed for the reason fixed above. Every other step passed, the new ones included: "HealthyData authenticates the test scripts by their client certificate" (the certificate alone `200` on a read and `200` on a dry run; the secret alone and both `200`; with the app-api's credential `401`) and "HealthyData audited every write of WebArchi's callers with their certificates" (`webarchi-app-api`: 376 with its certificate; `webarchi-installer`: 2; `webarchi-smoke`: 1).
  - `pnpm test:gui` on that stack after the smoke suite: **104/104 passed** (19.4 minutes).
  - **HealthyData's audit log of the whole run:** every write of the app-api with its certificate: 1,090 `POST /triples/transaction` with `200` and 3 with `409`, 143 `POST /triples/batch` with `201`; the installer's 2 batches with its certificate; the scripts' dry run with theirs. The one line with `bearer` is the smoke suite's deliberate shape insert with the app-api's secret from this machine (`403`). The guard refused exactly the deliberate calls: twice `401` `missing` (the suite's check, and the `curl` above), `401` `wrong-secret`, `401` `conflicting-credentials` (CN `webarchi-smoke` with the app-api's credential, logged with the certificate's fingerprint), and `403` `validation:audit`. No `DeprecationWarning`.
  - **Renewal picked up by the app-api:** `WEBARCHI_CERT_DURATION=10m pnpm stack:test:up` gave every sidecar a certificate of ten minutes (the app-api's serial `2890…6795`, valid until 11:49:21); a model created and deleted through the app-api right then was written with the certificate. `app-api-cert` renewed at 11:45:17 (serial `8687…2009`, until 11:55:17). At 11:50:50, after the first certificate had expired, another model created and deleted through the app-api: 1 batch `201` and 2 transactions `200`, all with `credential: certificate`. HealthyData counts an expired certificate as not verified and would have audited the secret (`bearer`), so the app-api presented the renewed certificate on its new connections; no refusal was logged.
  - The stack was taken down.
- **Against HealthyData `main`:** every service healthy; HealthyData runs `origin/main (bf0929c)` and logs `TLS_CLIENT_CERT=optional is not enforced yet: client certificates are neither requested nor checked until mutual TLS (phase 1b) is implemented.`; `/health` reports `tls.clientCertificates: off`. `pnpm smoke:integration`: 106/107, 2 skipped (the two certificate steps, `"off" by HealthyData, not expected yet`), the CA step failed as above. HealthyData's audit log: every write with the secrets (`bearer`), as HealthyData `main` asks for no certificate: 351 transactions `200` and 2 `409`, 23 batches `201` and the deliberate `403` of the app-api, 2 batches of the installer. `pnpm healthydata:check`: the smoke stack and the preview on `origin/main (bf0929c)`. Taken down.

**Run 2, with the fix (the working tree of this commit), 12:37 to 12:58 UTC:**

- `pnpm check`: green; 194 test files with 2,354 tests, and the 10 performance tests.
- **Against `feat/client-certificates` (`4e19c1b`):** by hand from `smoke-cert`, the CA refused `webarchi-intruder` with the SAN `webarchi-intruder.webarchi-smoke.test` and `webarchi-smoke` without a SAN, and issued `webarchi-smoke` with `webarchi-smoke.webarchi-smoke.test`. `pnpm smoke:integration`: **107/107 passed, none skipped**; "the stack's CA issues no name outside its certificate policy": `dns name "webarchi-intruder.webarchi-smoke.test" not allowed`; `dns name "webarchi-smoke" not allowed`; the certificate and audit steps as in run 1.
- **The policy's removal, as the preview's way back describes it**, on that stack: with `.authority.policy` removed from `config/ca.json` by `jq` and `docker kill --signal HUP` (step-ca logs `reloading ...`), the CA issued `webarchi-intruder`; with the file put back and SIGHUP again, it refused it; after `docker restart` of the CA, the entrypoint wrote the policy again (its log line) and the CA refused it. The stack was taken down.
- **Against HealthyData `main` (`bf0929c`):** `pnpm smoke:integration`: **107/107 passed, 2 of them skipped** (the two certificate steps); the CA step passed with the same refusals. `pnpm healthydata:check`: smoke stack and preview on `origin/main (bf0929c)`. Taken down.

The GUI suite was not run again for the fix: it changes only how the smoke suite asks the CA, nothing that the stack or the GUI runs.

The preview was not touched; `pnpm healthydata:check` only read its HealthyData revision.

## Known limitations and follow-up

As in `commit-summary-healthydata-auth-w5c.md`.
