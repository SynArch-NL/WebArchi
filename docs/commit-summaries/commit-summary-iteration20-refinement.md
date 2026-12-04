# Commit summary: iteration 20, workset 1, the refinement and ADR-0016

## Scope

Workset 1 of iteration 20 (end-user authentication, authorization, and HTTPS), on branch `iteration20`, documentation only. The user decided on 2026-10-30 that the agent implements the iteration without approval per workset, with a small refinement per workset where needed, merges the three pull requests after the independent review and green CI, updates the preview after each merge, and edits `AGENTS.md` where the iteration asks. This workset records the decisions of the plan's section 5 in an ADR and brings the development plan, the development agreements, and `AGENTS.md` in line with them.

## Refinement of this workset

- The plan's section 5 is complete after the walk-through with the user; no decision was left open, so the ADR records all twenty with their alternatives in one document rather than splitting them.
- The DNS route for the preview's certificate was settled with the user the same day: `<dns-provider-1>` (`<its-name-servers>`) has no DNS API and lego knows no provider for it, so the DNS-01 challenge is delegated by a CNAME to a free deSEC zone (`acme.<domain>`), where lego's `desec` provider writes the TXT record; lego follows the CNAME by default since 4.9. The plan's section 2.7, its decision 5.4 and risk, and the todo's "Waiting for the user" name the three records at `<dns-provider-1>` and the token the user creates before the first rollout.
- `AGENTS.md`'s addresses stay `http://` until workset 2 changes the stacks; this workset changes its architecture bullets only (the end-user boundary, and the stale sentence on client secrets, which has not matched the code since W5d).

## Changes

- New `docs/adr/0016-end-user-authentication-and-https.md`: the context, the options, and the decision: users, credentials, and grants as triples under `acc:`; the registry's collision through the deleted triple IDs; the levels as administrators of users and grants without invisible rights on content; the roles per model, co-owners, templates, the tombstone and the admin's takeover; the stateless session with its two expiries, the `Secure` `SameSite=Strict` cookie per stack with the `Origin` check, the bearer header; scrypt and the password policy; the user's IRI as the actor and `actor/system`; the declared requirement per route that fails closed; HTTPS with the two sidecar variants and HSTS for the preview's name only; single sign-on as 20b; three pull requests. `docs/adr/README.md` lists it.
- `docs/development-plan.md`: iteration 20 rewritten to the plan (goal, contents, no Archi sources, acceptance, dependencies, size, the refinement, the deviations from the earlier text with their reasons, what is not in the iteration); iteration 20b added; decision H marked decided in §5.
- `docs/development-agreements.md`: §2 the app-api's responsibilities (authentication, sessions, authorisation) and the web's "not" (no decision of its own on what a user may do), and a new rule "End users are the app-api's"; §7 the actor as the signed-in user and the new status codes; §10 the web over HTTPS in every stack and the LAN exception until the second rollout; §12 decision H decided.
- `AGENTS.md`: the bullet on HealthyData's client secrets corrected to the client certificates and the secrets that remain (the smoke stack's fixed non-secrets named by place); a new bullet on the end-user boundary (the levels, the roles, the declared requirement, the web, the actor).
- `docs/healthydata-authentication-plan.md`: W7 points to the plan and ADR-0016.
- `docs/end-user-authentication-plan.md`: the status; section 2.7, decision 5.4, and the risk with the deSEC delegation and the name `<preview-name>`.
- `docs/todo.md`: workset 1 done and workset 2 next, the user's decision on the agent's autonomy in the decisions table, the steps at deSEC and `<dns-provider-1>` under "Waiting for the user", the next step.

## Archi sources

None.

## Validation

- `npx prettier --check` on every changed file and `git diff --check`: clean.
- Documentation only: no `pnpm check` and no stack run. HealthyData `main` is `7a96e79`; the preview runs `edf0f0c` (`commit-summary-iteration20-preview-check.md`).
- Not performed: a pull request; pull request A opens after workset 2.

## Known limitations and follow-up

- The user creates the deSEC zone and token and the three records at `<dns-provider-1>` before the first preview rollout; workset 2 builds the sidecar that uses them and names the way back (the stack's root with the router's name).
- `AGENTS.md`'s environment addresses and `README.md` change to `https://` in workset 2.

The installation's values in this summary were replaced by placeholders on 2026-12-04 (#291).
