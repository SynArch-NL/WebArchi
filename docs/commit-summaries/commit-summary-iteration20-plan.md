# Commit summary: the plan of iteration 20, end-user authentication, authorization, and HTTPS

## Scope

Documentation only, on the new branch `iteration20` from `main` at `9615608` (the merge of #42), created at the user's request on 2026-10-29. The user asked for a plan to implement authentication and authorization in WebArchi, and the same day asked to include the implementation of HTTPS in it:

- people sign in with a username and a password first; single sign-on comes later;
- an administrator creates users and sets their level: admin (users and the access to models), model admin (the access to models), and user;
- a user may give others read, or read and update, access to a model they own;
- HTTPS is implemented in this iteration, not left to the production hosting of iteration 22.

The plan builds on HealthyData's ADR 0001 (`main` `edf0f0c`), which leaves end-user authentication and authorization to the application and passes the user through as the opaque `x-on-behalf-of` only; no change in HealthyData is needed or proposed.

## Changes

- New `docs/end-user-authentication-plan.md`:
  - the requirements and a verified map of what exists (the single actor `actor/local`, the fixed `x-on-behalf-of`, the 39 routes of the app-api, the hash routes of the web, the plain-HTTP web next to the TLS of every other hop, the host-side addresses of the tests);
  - the design: levels and roles with their matrix; users, credentials, and grants as triples under an access vocabulary `acc:` with shapes, a registry resource that makes concurrent writes collide, and grants outside the model's scope; scrypt, a stateless signed session token as a `Secure` cookie for the web and a bearer header for other shells, the actor per request in the provenance and in `x-on-behalf-of`, the bootstrap admin from a generated secret; the new and changed contracts with their error codes and a declared requirement per route; three GUI slices (session, model access with a read-only workbench, administration); HTTPS for the web from the stack's own CA with a certificate sidecar, nginx on TLS with a redirect of plain HTTP and HSTS, the CA policy with an IP allow list for the preview's addresses, the root installed on the devices, and the host side on `https://`; the stacks, scripts, tests, and the preview rollout; single sign-on with OpenID Connect as iteration 20b, designed now;
  - ten worksets with their order (HTTPS before the first password), fourteen decisions with a default each, the risks, the documents that change, and what is deliberately out of scope.

  A separate file, as the HealthyData authentication plan was: workset 1 moves the worksets into the development plan's iteration 20 and records the decisions in ADR-0016. Deviations from the development plan's text of iteration 20, with their reasons: local accounts before OIDC (the user's requirement), HTTPS for the web now instead of with iteration 22 (the user's requirement), share links with permissions and per-user template collections to the backlog.

- `docs/todo.md`: the current workset and the branch, iteration 20 as the current iteration, the worksets of iteration 20 with their status, the decisions of section 5 under "Waiting for the user", and the next step (workset 1, then workset 2).

## Archi sources

None. Archi has no users, no permissions, and no transport security; nothing is ported.

## Validation

- `npx prettier --check` on the three changed files and `git diff --check`: clean.
- No code changed, so no `pnpm check` and no stack run; the facts of section 1 of the plan were read from the code on `main` `8b7a82e` (the route list, the actor, the client's `onBehalfOf`, the compose files, the test addresses) and from HealthyData `main` `edf0f0c` (ADR 0001, the API layer's `x-on-behalf-of`, the PKI pattern). #42, merged since, changes a test of the certificate scripts only.
- Not performed: the smoke and GUI suites (not affected by documentation), a review (this commit opens no pull request; the iteration's pull request gets the review of `AGENTS.md`).

## Known limitations and follow-up

- The fourteen decisions of section 5 are defaults until the user decides; workset 1 takes them with the user and records them in ADR-0016.
- Two details of the HTTPS design are to be verified when workset 2 builds them: the reload hook of `issue-and-renew.sh` must signal nginx's master process (PID 1 in the nginx image), not a worker, and the CA policy needs an IP allow list, which is a change to WebArchi's copy of `ca-entrypoint.sh`.
- The preview's first update after workset 2 needs the stack's root on every device, and the first after workset 4 an account; both rollouts are planned with workset 10 and announced in `docs/todo.md`.
