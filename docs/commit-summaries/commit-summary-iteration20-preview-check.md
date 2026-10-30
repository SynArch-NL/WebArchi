# Commit summary: the check of HealthyData's authentication work and of the preview before iteration 20

## Scope

Documentation only, on branch `iteration20`. On 2026-10-30 the user asked whether HealthyData's authentication work is finished enough to continue with iteration 20; this records the check and corrects `docs/todo.md`, whose "Waiting for the user" section still listed preview rollouts that had been done.

## What was checked, and the outcome

- **HealthyData `main`** is `7a96e79` (its pull request #51, 2026-10-29: the exception filter's log texts and a `415` row in `docs/api/api-layer.md`; no controller, DTO, or OpenAPI change). Its phases 0, 1, 1b.1, 1b.2, and 2 are built; phase 3 (an identity provider for HealthyData's own callers) is optional and not built, and concerns no end user. No pull request is open in HealthyData or in WebArchi. HealthyData's CI on `main` is green for every merge up to #51.
- **The contract:** WebArchi's daily CI run of 2026-10-29 11:18 UTC, after #51 merged, was green, so the smoke suite's contract check holds against `7a96e79`; `node scripts/healthydata-contract.mjs check --url https://localhost:3010 --ca .cache/pki/preview/root_ca.crt` confirms the snapshot against the preview's HealthyData as well.
- **The preview** runs WebArchi `main` `8b7a82e` (the app-api's `GET /api/health`) and HealthyData `edf0f0c` (#50) since 2026-10-28, one fix behind `main`: `pnpm healthydata:check` fails for the preview until the next `pnpm stack:preview:update`. Its HealthyData container has `TLS_MODE=required`, `TLS_CLIENT_CERT=required`, `DB_USER=onedb_api`, `DB_SSL_MODE=verify-full`; its `/health` reports `authentication.mode: enforced` and `tls.clientCertificates: required`; PostgreSQL holds the roles `onedb_api` and `onedb_owner` next to the superuser `onedb`, the database is owned by `onedb_owner`, and HealthyData is connected as `onedb_api` with `/CN=onedb_api` over SSL. `pnpm healthydata:certificates -- preview` reports every caller ready (the app-api, the installer, and the test scripts each through a renewal and past the expiry of their earlier certificate, every audited request with the certificate). So W2, W5a to W5d, and W6 of the HealthyData authentication plan, and the editing package (#39, #40), are on the preview.
- **Conclusion:** HealthyData's authentication work is complete for WebArchi's purposes, every WebArchi workset that followed it is merged and rolled out, and nothing of it blocks iteration 20. The only open item is the routine preview update to HealthyData `7a96e79`, which the user runs when convenient.

## Changes

- `docs/todo.md`: the six "Waiting for the user" bullets on the preview rollouts of W2, W5a, W5b, W5d, W6, and the editing package replaced by one bullet with the checked state and the pending routine update; the "HealthyData" line of the current state updated to `main` `7a96e79` and the preview on `edf0f0c`. The bullet on `AGENTS.md`'s wording about client secrets stays: it is the user's to change.

## Archi sources

None.

## Validation

- The commands above, all read-only: `docker inspect` and `psql` over the socket of the preview's PostgreSQL, the two health routes, `pnpm healthydata:check`, `pnpm healthydata:certificates -- preview`, the contract check against the preview, `gh pr list` and `gh run list` for both repositories, and `git log` of the script-managed HealthyData clone after `git fetch`.
- `npx prettier --check docs/todo.md` and `git diff --check`: clean.
- Not performed: a stack start or update, a smoke run (the preview is not on HealthyData `main`, so a smoke run against it would not count anyway; the smoke stack was not started).

## Known limitations and follow-up

- The preview update to HealthyData `7a96e79` is the user's to run; it also brings the preview to WebArchi `main` `9615608` (#42, a test change only).
- The stale `AGENTS.md` sentence on HealthyData's client secrets remains for the user; workset 1 of iteration 20 proposes wording for it together with the end-user boundary.
