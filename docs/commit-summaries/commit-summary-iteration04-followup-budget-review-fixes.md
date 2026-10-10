# Commit summary: follow-up of iteration 4, review fixes of pull request #7

## Scope

Workset F6, continued: the fixes for the "Claude review" of pull request [#7](https://github.com/SynArch-NL/WebArchi/pull/7), which raises the capacity budget to 200,000 triples. The review has 5 findings, all of which are fixed here.

## Findings and fixes

1. **The web proxy refused or timed out the imports that the budget now allows.** The `/api/` location of `apps/web/nginx.conf` used the nginx defaults: a body of at most 1 MiB and a read timeout of 60 s. The large model of 197,051 triples is 3.4 MB and imports in 47 s, so through the web it would get 413 from nginx; an import longer than 60 s would get 504 while the app-api still works. Reproduced on the smoke stack: 2 MiB through the web gave nginx's 413, and straight to the app-api its own 400 `InvalidFile`. The web does not call the import yet, so this was latent until the GUI import.
   - **Fix:** `client_max_body_size 32m` (the app-api's `WEBARCHI_IMPORT_MAX_BYTES`), and `proxy_send_timeout` and `proxy_read_timeout` of 180 s, above the app-api's write timeout of 120 s.
   - **Smoke step** (`tests/integration/smoke-suite.mjs`, "web passes an import above 1 MiB to the app-api"): 2 MiB that is no `.archimate` file goes through the web container and must get the app-api's 400 `InvalidFile`, not nginx's 413. It writes nothing. `docs/testing.md` lists the step.
2. **The conclusion of the addendum named only the app-api's 120 s.** The tighter limit is HealthyData's 30 s for the validation, whose share of the 47 s import was not measured.
   - **Fix:** the conclusion in `docs/measurements/iteration04-storage.md` names both limits, and the audit of the dataset of 221,218 triples (10.0 s) as the indication of the margin. It also records the proxy limits of finding 1.
3. **The budget line of the development agreements §9** led with a colon into sub-bullets that are not part of its measurement.
   - **Fix:** the measurement ends with a full stop, and "How the budget applies:" introduces the sub-bullets.
4. **The decision of ADR-0010** still stated 120,000 without a pointer to the update.
   - **Fix:** the decision bullet keeps its original text and adds "raised to 200,000 on 2026-10-09; see the consequences".
5. **Memory figures in GB** were GiB values from `docker stats`.
   - **Fix:** ADR-0010, both measurement addenda, and the commit summary of the budget now say GiB.
   - **Not changed:** the merged summary `commit-summary-iteration04-followup-incremental.md`. Its "about 1.5 GB" (1.48 GiB, 1.59 GB) is approximate, not wrong.

`docs/todo.md`: F6 is done up to the merge.

## Validation

All stack tests use HealthyData `main` `a896b3c` (`pnpm healthydata:check`: OK).

- `pnpm check`: exit 0 (610 unit and contract tests, plus the performance budgets).
- **Smoke suite** on a clean smoke stack with the new web image: `pnpm smoke:integration` passes all 23 steps, including the new proxy step.
- **Preview:** `pnpm stack:preview:update` after the commit, which rebuilds the web with the new proxy settings. The data and the install variant are kept.

## Limitations and follow-up

- **Validation margin:** HealthyData does not report how long the validation of a write takes, so its margin to the 30 s of a model near the budget is estimated from the audit, not measured.
