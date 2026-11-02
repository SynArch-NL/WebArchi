# Commit summary: iteration 20c, workset E1, the addition and its record

## Scope

Workset E1 of iteration 20c, on the new branch `email-login` from `main` at `bfccc11` (the merge of #46), at the user's request of 2026-11-02: "the e-mail address becomes the mandatory login; it must be verified; and a second way to sign in, with a one-time token sent by mail instead of the password", to be built now on a new branch and described in the documented plan as an addition. This workset writes that addition and records its decisions; E2 to E7 build it.

## Changes

- `docs/end-user-authentication-plan.md`: section 9, "Addition (2026-11-02)": the requirements, what exists, the design (the data with `acc:emailVerifiedAt` and the address kept optional in the shapes so that the preview's existing users stay valid, the six-digit code in the app-api's memory, verification by a code, the optional password, mail through SMTP with Mailpit for the smoke stack, the routes, the limits, the web, the bootstrap admin's address), decisions 9.1 to 9.12, worksets E1 to E7, and the risks; the status line and section 8 note the addition.
- New `docs/adr/0017-email-login-and-one-time-codes.md`, and its row in `docs/adr/README.md`; it changes ADR-0016's decision 5.8 (the directory shows the address to every signed-in user).
- `docs/development-plan.md`: iteration 20c.
- `docs/todo.md`: the worksets of 20c, the open mail provider under "Waiting for the user", the preview's first login removed as done (the user, 2026-11-02), the next step.

## Decisions

Decision 9.1's core is the user's requirement; 9.2 to 9.7 and 9.9 to 9.12 are the agent's choices under the request to build it now, each with its reason in the plan, and stand until the user decides otherwise; 9.8, the preview's mail provider, is open and the user's. The choices that the user may want to look at first: 9.2 (the address visible to every signed-in user, as the username was), 9.3 (a six-digit code rather than a link), and 9.9 (the bootstrap admin's address trusted from the configuration).

## Archi sources

None: Archi has no users.

## Validation

`pnpm format:check`; documents only.

## Known limitations and follow-up

- E2 to E7 follow on this branch, one pull request at the end.
- The preview's rollout waits for the mail provider (9.8).
