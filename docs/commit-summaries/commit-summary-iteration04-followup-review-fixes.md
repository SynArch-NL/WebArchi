# Commit summary: follow-up of iteration 4, review fixes of pull request #6

## Scope

Workset F5: the fixes for the "Claude review" of pull request [#6](https://github.com/SynArch-NL/WebArchi/pull/6) (worksets F1 to F4 against `main`). The review has 8 findings, all of which are fixed here.

## Findings and fixes

1. **The documented installer check failed on the smoke stack** (`docs/testing.md`). It used the default profile `empty`, which since F1 counts the smoke stack's demo model as stale. Reproduced: exit 1 with 7,084 stale triples. With the token, `install` would have removed the demo model.
   - **Fix:** the example passes `--profile demo` and says that the profile must match the stack. Run against the smoke stack, it exits 0.
2. **The capacity budget is enforced per model, not per dataset.** The app-api compares a model on its own with the budget of 120,000 triples, and HealthyData does not report its triple count. The measurement addendum ("still enforced") and the development agreements §9 ("a dataset holds at most 120,000 triples, semantic assets included") overstated that; the fill scenario reached 248,980 triples through app-api imports.
   - **Fix:** §9, the addendum, and the comment of `ModelStoreOptions.tripleBudget` now say what the check does and what it cannot see. The dataset as a whole is bounded by HealthyData's limit of 250,000 triples, which full validations fit with the heap of 2048 MB.
   - **Not changed:** the check itself. Enforcing the budget for the whole dataset needs a count in HealthyData or `SHACL_MAX_DATA_TRIPLES` set to the budget, and the budget is the user's decision (ADR-0010). Both are in `docs/todo.md` under "Waiting for the user".
3. **"Model data is never touched"** (`docs/testing.md`) contradicted the removal of the demo model under `empty`.
   - **Fix:** imported models are never touched, and the demo model belongs to the installation.
4. **The CLI header of `semantic-install`** (`packages/semantic-install/src/cli.ts`) said that the mutation token is needed only for stale asset triples.
   - **Fix:** it now also names the demo model: an older one, and one that the profile does not have.
5. **The `demo` variant resets changes to the demo model on every update.** That is how the installer keeps the profile current, but it was not documented, and it matters once models can be edited.
   - **Fix:** `AGENTS.md` and `docs/testing.md` say that changes to the demo model do not survive an update, and that a model that is to keep its changes is imported.
   - **Backlog:** an item for the editing iterations (iteration 9): install the demo model only when it is missing, or keep it a fixture.
6. **`chooseProfile` kept the chosen profile before the update succeeded.** A failed `pnpm stack:preview:update -- --profile empty` still switched the profile of later updates, so a later plain update would remove the demo model unexpectedly.
   - **Fix:** `chooseProfile` (`scripts/lib/install-profile.mjs`) no longer writes. The new `keepProfile` keeps a profile asked for, and `scripts/stack.mjs` calls it only after `docker compose up` succeeded. That success includes the installation, because the app-api waits for `semantic-install` with `service_completed_successfully`. The smoke stack keeps nothing.
   - **Tests:** `scripts/lib/install-profile.test.mjs` checks that choosing keeps nothing, that a kept profile is chosen afterwards, and that the smoke stack keeps nothing.
7. **The comment of the budget default** (`apps/app-api/src/config.ts`) named the memory limit of 160,000 triples as if it were current.
   - **Fix:** it says that the budget was set when the heap of 512 MB gave that limit.
8. **ADR-0007** still described whole-dataset validation per write.
   - **Fix:** a sentence that the WebArchi stacks validate incrementally since HealthyData `a896b3c`.

`docs/todo.md`: F5 is done up to the merge; the merge and the capacity budget wait for the user.

## Validation

- `pnpm check`: exit 0 (610 unit and contract tests, plus the performance budgets).
- `HEALTHYDATA_API_BASE_URL=http://localhost:3011 node packages/semantic-install/src/cli.ts check --profile demo`: exit 0 on the clean smoke stack (HealthyData `main` `a896b3c`).
- **No smoke run.** The changes are documentation, comments, and the moment at which `scripts/stack.mjs` keeps a profile. None of them changes a contract, a fixture, or a flow of the smoke suite; the smoke stack keeps no profile and always installs `demo`.
- **Preview:** `pnpm stack:preview:update` after the commit. That exercises the changed `stack.mjs` without `--profile`, which keeps nothing.

## Limitations and follow-up

- The capacity budget still applies to a model on its own (finding 2); the dataset as a whole waits for the user's decision.
- The demo model under `demo` stays a fixture until the editing iterations decide otherwise (finding 5).
