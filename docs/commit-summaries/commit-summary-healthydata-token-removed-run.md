# Commit summary: the smoke and GUI run against HealthyData without its mutation token

## Scope

The run that shows WebArchi working with HealthyData's mutation token gone: the full smoke and GUI suites on a clean smoke stack whose HealthyData is the branch of its pull request #35, `chore/remove-mutation-token` at `9cf9e21`, on commit `d8f2082` of `chore/healthydata-token-removed` (`commit-summary-healthydata-token-removed.md`). This commit only records the run; the code is that of `d8f2082`.

## Changes

- `docs/commit-summaries/commit-summary-healthydata-token-removed-run.md` (this file).

No Archi source was ported.

## Validation

**Against:** HealthyData `chore/remove-mutation-token` at `9cf9e21`, through `WEBARCHI_HEALTHYDATA_REF=chore/remove-mutation-token`; WebArchi `d8f2082` with a clean working tree (the app-api reported revision `d8f2082`). Results against a branch say nothing about WebArchi's `main` (`docs/testing.md`).

The whole session ran under the machine's smoke lock, 2026-10-22 from 11:58 to 12:32 UTC:

- `pnpm check`: green; 190 test files with 2,292 tests (the token's tests removed), and the 10 performance tests. An earlier attempt failed on a timing test of the web (`fd81962`, `commit-summary-web-import-status-test.md`).
- **Clean smoke stack** (`pnpm stack:test:down`, then `pnpm stack:test:up`): every service healthy; HealthyData runs `origin/chore/remove-mutation-token (9cf9e21)`; neither HealthyData (`TRIPLE_MUTATION_TOKEN`) nor the app-api (`HEALTHYDATA_MUTATION_TOKEN`) has the variable; the installer installed the profile `demo` with its credential; the app-api loaded the metamodel.
- `GET https://localhost:3011/health`: `authentication.mode: enforced`, `tls.mode: required`.
- `POST /triples/transaction` with only the old smoke stack's token in `x-triple-mutation-token`: `401`.
- `pnpm healthydata:contract`: the running HealthyData equals the snapshot without the header.
- `pnpm smoke:integration`: **101/101 passed, none skipped** (3 minutes), with the enforcement steps (`401` without and with a wrong credential; the app-api's `403` on `shapes:write` and `validation:audit`; HealthyData's certificate from the stack's CA).
- `pnpm test:gui` on that stack after the smoke suite: **103/103 passed** (18.9 minutes).
- **HealthyData's audit log of the run:** the app-api wrote with its bearer credential only: 1,090 `POST /triples/transaction` with `200` and 3 with `409` (the suites' deliberate concurrent edits), 143 `POST /triples/batch` with `201`, and one `403`, the smoke suite's deliberate shape insert; the installer 2 batches. No line mentions a mutation token. The guard refused exactly the four deliberate calls: `401` without a credential and with a wrong secret on `GET /triples`, `401` for the header alone on the transaction, and `403` `validation:audit`.
- The stack was taken down afterwards.

## Known limitations and follow-up

As in `commit-summary-healthydata-token-removed.md`: merged the same day as HealthyData #35, then the preview with a plain `pnpm stack:preview:update` and the dataset fingerprint before and after, after the user's approval.
