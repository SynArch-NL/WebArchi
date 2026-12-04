# Commit summary: iteration 20, workset 10, acceptance and close

## Scope

Workset 10 of iteration 20 (end-user authentication, authorization, and HTTPS; ADR-0016; the plan's section 3, "Acceptance and close"), on branch `iteration20` after the merge of pull requests A (#43) and B (#44): the acceptance of the iteration established and recorded, the result in the development plan, ADR-0015's sentences on iteration 20 brought to what was built, and `docs/todo.md`; **pull request C** opens with it. The preview rollout, the other half of this workset (one rollout, bringing HTTPS on the public name and the login together, since pull requests A and B are merged before it), cannot run yet: it waits for the user's deSEC token and records at `<dns-provider-1>` (`docs/todo.md`, "Waiting for the user"), and is recorded here as open rather than done.

## The acceptance, as the development plan states it

Every criterion but the preview's holds on the smoke stack with HealthyData `main` `7a96e79` (`pnpm healthydata:check test`) and in CI (the run of pull request B on its head `5608915`, 2026-10-31, whose tree equals the merge commit `cd88ade`; CI runs on pull requests, not on merge commits), as the stack runs recorded in the summaries of worksets 6b, 8b, 9, and the review fixes show:

| Criterion | Where it is shown |
|-----------|-------------------|
| The smoke suite's matrix calls every route as anonymous, a user without a grant, a reader, an editor, an owner, a model admin, and an admin, and every answer is the one the plan's matrix prescribes | the 401/403 matrix over the OpenAPI document with the oracle of `scripts/lib/access-expectations.mjs` (workset 6b), 135 of 135 smoke steps |
| After an edit by a signed-in user the model's last change and HealthyData's audit line name `<base>user/<id>` | the provenance step of the smoke suite (the editor's edit, the container's log) |
| A login writes nothing: the read smoke's fingerprint is equal before and after its reads | the read smoke as the reader (workset 6b) |
| The web is HTTPS on both stacks, verified against the stack's root; plain HTTP is redirected; no HSTS from `localhost` | the TLS step of the smoke suite (workset 2); the GUI tests through `https://localhost:5274` |
| The Playwright flows: the login with a kept route, the forced change, a reader without edit entry points, an editor editing, an owner sharing, a grant taken away while the model is open, the administration | `session.spec.ts`, `read-only.spec.ts`, the editing specs as the owner, `access.spec.ts`, `admin-users.spec.ts`: 111 of 111 GUI tests |
| The preview runs with the login and the first admin, every existing model has an owner, and devices on the local network open `https://<preview-name>:5273` without a root to install | **open**: the rollout waits for the user's DNS credentials; the preview runs WebArchi `main` `8b7a82e` and HealthyData `edf0f0c` (`pnpm healthydata:check preview` fails until the update) |

## Changes

- `docs/development-plan.md`: the result of iteration 20 under its section, with what is still open.
- `docs/adr/0015-access-to-healthydata.md`: a note under its status, and the sentences on iteration 20 (the signed-in user's IRI as `x-on-behalf-of`, `actor/system` for the calls before the user is known and outside a request, local accounts before OIDC, finding D1 closed by the rollout), as workset 10 of the plan's section 3 asks. A deviation from the plan's section 7, which foresaw the status note alone with the ADR unchanged: the sentences are updated under the note, so that the ADR no longer states what the code does not do.
- `docs/todo.md`: the merge of pull request B, workset 10, the next step.

## Archi sources

None.

## Validation

- `pnpm format:check` on the documents. No code changes: no tests to run; the suites of the merged head are those of pull request B's CI run.
- Not performed: the preview rollout (blocked, above) and with it the fingerprint and the listed `acc:User` and `acc:Grant` subjects before and after, which the plan asks the rollout's summary to record; they follow in the summary of the rollout once the user has provided the credentials.

## Known limitations and follow-up

- The preview rollout: once `.cache/preview-dns-credentials` and the records at `<dns-provider-1>` exist, `pnpm stack:preview:update` (a rehearsal with `ACME_SERVER=staging` first) brings HTTPS on the public name, the login, the first admin (`.cache/preview-admin-password`, the first password only), and the owner grants; the user then changes the password, creates a second admin, and shares or hands over the models in "Access...". The rollout's summary records the fingerprint and the access subjects.
- `AGENTS.md`'s wording on the end-user boundary is the user's to change (the plan's section 7); the agent updated it in pull request A at the user's request and proposes no further change.
- Iteration 20b (single sign-on) is designed in the plan's section 2.9 and waits for the user's choice of provider.

The installation's values in this summary were replaced by placeholders on 2026-12-04 (#291).
