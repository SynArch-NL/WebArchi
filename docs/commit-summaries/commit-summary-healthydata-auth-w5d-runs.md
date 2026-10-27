# Commit summary: HealthyData authentication W5d, the stack runs and the fingerprint fix of the audit step

## Scope

The stack runs of W5d (`commit-summary-healthydata-auth-w5d.md`, commit `82617a8` on `feat/healthydata-client-certificates-required`) against HealthyData `main`, and the one fix they called for: the smoke suite's audit step did not recognise its own certificate of another CA in HealthyData's refusals.

## Changes

- **Fix:** `checkAuditCredentials` in `scripts/lib/healthydata-certificates.mjs` compared the `deliberate` fingerprints of the suite's foreign certificate (bare lowercase hex, from `makeForeignCertificate`) with the fingerprint in HealthyData's `refused` line, which HealthyData writes as Node shows it, uppercase with colons (`B6:BE:3B:…`). The suite's two deliberate refusals (`certificate-not-verified`, `DEPTH_ZERO_SELF_SIGNED_CERT`) were then taken for refusals of a caller's certificate, and the step failed. Both sides are now normalised (no colons, lowercase); the unit test uses HealthyData's format.
- `docs/commit-summaries/commit-summary-healthydata-auth-w5d-runs.md` (this file).

No Archi source was ported.

## Validation

Under the machine's smoke lock (`flock /var/lib/ci-locks/smoke.lock`), 2026-10-27, HealthyData `main` at `d36e4bc` (`WEBARCHI_HEALTHYDATA_REF` unset; `pnpm healthydata:check`: the smoke stack on `origin/main (d36e4bc)`).

**Run 1, W5d at `82617a8` (clean working tree), 00:15 to 00:48 UTC:**

- `pnpm check`: green; 196 test files with 2,365 tests, and the 10 performance tests (4 files).
- A clean smoke stack (`pnpm stack:test:down`, `pnpm stack:test:up`): every service healthy; the scripts' certificate exported (CN `webarchi-smoke`, 24 hours); the app-api loaded the metamodel.
- `pnpm smoke:integration`: **106/107**. Every new step passed: "HealthyData takes nothing but a client certificate of the stack's CA" (`401` without anything, with a bearer credential alone, with a certificate of another CA, CN `webarchi-smoke`, alone and with a bearer credential; `200` with the scripts' certificate), "the app-api's client can change no shapes and audit nothing" (from inside the app-api's container: `403 shapes:write`, nothing written, `403 validation:audit`, `200` on the capabilities), "HealthyData authenticates the test scripts by their client certificate" (`200` on a read and on a dry run, `401` with another client's bearer credential beside it), the CA's policy, the database steps. The audit step failed for the reason fixed above.
- `pnpm test:gui` on that stack after the smoke suite: **104/104 passed** (17.5 minutes).
- HealthyData's audit log of the whole run, checked with the fix: `webarchi-app-api` 1,237 requests, `webarchi-installer` 2, `webarchi-smoke` 1, all `credential: certificate`; refused only the deliberate calls (2× `certificate-required`, 2× `certificate-not-verified` of the foreign certificate, 1× `conflicting-credentials`, 1× `403` `validation:audit` of the app-api with its certificate); no `certificate-ignored`.
- `pnpm healthydata:certificates -- test` on that stack: `NOT YET` for all three, as expected on a new stack (no renewal yet; the earlier certificate "valid until" a day later), with the app-api's audited requests, the installer's last run (succeeded, 2 writes with its certificate) and the scripts' read with the certificate alone (`200`) reported. `pnpm healthydata:fingerprint -- test`: `{"count":24224,"highest":"24224",…}`.

**Run 2, with the fix (the working tree of this commit; the app-api's image reported `82617a8-dirty`), 00:48 to 01:24 UTC:**

- **2a, a clean smoke stack with 24-hour certificates:** `pnpm smoke:integration` **107/107 passed, none skipped**; the audit step: `webarchi-app-api: 377 with its certificate; webarchi-installer: 2 with its certificate; webarchi-smoke: 1 with its certificate; no certificate ignored or refused` (the app-api's and the scripts' counted from the suite's start). `pnpm test:gui`: **104/104 passed** (17.4 minutes). HealthyData's log: every request of the three callers with `credential: certificate` (1,237, 2 and 1), the same deliberate refusals as in run 1, no `certificate-ignored`, no `DeprecationWarning`, and no startup warning about `secretHashes` or clients without `certificateSubject`.
- **2b, renewals under `required`:** a clean stack with `WEBARCHI_CERT_DURATION=10m` (every client certificate 10 minutes, renewed after about 6.7). Right after `up`, `pnpm healthydata:certificates -- test` reported `NOT YET` (no renewal). The scripts' copy taken at `up` expired at 01:20:26. At 01:22, eleven minutes after `up`, a model created and deleted through the app-api (`204`), then `pnpm healthydata:certificates -- test`: **`READY` for all three** (each sidecar renewed at about 01:16, every earlier certificate expired by 01:21:26; the app-api's 3 requests since with its certificate; the installer's last run succeeded; the scripts' read with the current certificate alone `200`), and the scripts' expired copy was taken again first (valid until 01:26:24). Then `pnpm smoke:integration`: **107/107 passed** while the sidecars renewed again during the run (`app-api-cert` at 01:22:51, `smoke-cert` at 01:22:29): the app-api followed its renewal (380 requests, all `credential: certificate`, no `certificate-expired` refusal), and the suite's `ScriptsCertificate` took the scripts' copy again mid-run (valid until 01:32:29 afterwards). The stack was taken down (`pnpm stack:test:down`, which removed `.cache/pki/smoke/`).

The preview was not touched: only read, `docker ps` and `docker logs` of its HealthyData and of its three client sidecars (HealthyData `d36e4bc` there since 2026-10-26, under `optional`; the sidecars renewed on 2026-10-26 between 15:15 and 16:39 UTC; no `certificate-ignored` and no audit line yet since its HealthyData started).

## Known limitations and follow-up

As in `commit-summary-healthydata-auth-w5d.md`.
