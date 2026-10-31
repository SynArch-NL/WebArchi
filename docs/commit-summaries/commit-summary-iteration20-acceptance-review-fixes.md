# Commit summary: iteration 20, the review fixes of pull request C

## Scope

The fixes for the review of pull request C (#45, workset 10 of iteration 20, documents only), on branch `iteration20`. The review of 2026-10-31 took the lighter form of `AGENTS.md` for documentation that makes design statements: the finders of the code review skill checked the statements against the code and the agreements, and the agent then refuted every finding itself against the documents and the code, as the run came without its own verification. Twelve findings, none refuted; all fixed here.

## The findings and their fixes

| # | Finding | Fix |
|---|---------|-----|
| 1 | The documents still described two preview rollouts (HTTPS alone after A, the login after B), but `main` carries both and `scripts/stack.mjs` refuses a preview start without the DNS credential: one rollout brings everything | "The preview rollout, one for both pull requests" in ADR-0015, the development plan's result, `docs/todo.md` (the current workset, the Waiting bullets, the next step, the table), and the acceptance summary |
| 2 | ADR-0015's context said in the present tense that WebArchi has no end users and attributes every change to `actor/local` | "At the time of this decision ..."; the user's IRI and `actor/system` since iteration 20; the installer's `actor/installation` |
| 3 | The acceptance was attributed to a CI run on the merge commit `cd88ade`, which does not exist (CI runs on pull requests) | The run on the head `5608915`, whose tree equals `cd88ade`; the pull request body likewise |
| 4 | ADR-0015's actor paragraph opened with "sends `actor/local` ... with every call" in the present tense and then said something else replaces it | "sent ... with every call until iteration 20" |
| 5 | "Every route then needs a signed-in user" overstated it: the login, the health route, and the OpenAPI document are public | "every route but the login, the health route, and the OpenAPI document" |
| 6 | "For every call inside a request" was too wide: the reads before the user is known carry `actor/system` | "for every call made once the user is known; `actor/system` names the calls before that (the authentication's own read, the login's reads, the public routes) and the app-api's own calls outside a request" |
| 7 | `docs/todo.md`'s "Last updated" was not bumped | 2026-10-31 |
| 8 | The acceptance summary's lead said every criterion holds while its table marks the preview's open | "Every criterion but the preview's" |
| 9 | The parenthetical for `actor/system` named the bootstrap twice and left out the metamodel load and the health probes | The four calls as `config.ts` and `systemActorIri` name them |
| 10 | The summary cited the plan's section 7 for the updated ADR sentences, while section 7 foresaw a status note with the ADR unchanged; workset 10 of section 3 asks for the update | Workset 10 cited; the deviation from section 7 recorded with its reason |
| 11 | The HealthyData authentication plan's row of decision 6.2 still said the OIDC subject replaces the actor in iteration 20, which ADR-0015 now retracts | A parenthetical in the row: as planned then; the user's IRI since iteration 20, the OIDC subject of 20b an external identity |
| 12 | "Fourteen worksets in three pull requests" counted 20b's row; iteration 20 has thirteen | "thirteen worksets (1 to 10, with 4, 6, and 8 split in two)" |

Left as they are: the planned contents of iteration 20 in the development plan ("two preview rollouts") and the row of workset 2 in `docs/todo.md`, which record what was planned; the result paragraph says what came of it.

## Changes

`docs/adr/0015-access-to-healthydata.md`, `docs/development-plan.md`, `docs/todo.md`, `docs/healthydata-authentication-plan.md`, `docs/commit-summaries/commit-summary-iteration20-acceptance.md`.

## Archi sources

None.

## Validation

`pnpm format:check` on the documents; no code changes.

## Known limitations and follow-up

None beyond the open preview rollout, recorded in the acceptance summary.
