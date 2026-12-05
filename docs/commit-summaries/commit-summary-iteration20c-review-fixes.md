# Commit summary: iteration 20c, the review fixes of pull request #47

## Scope

The fixes of the independent review of pull request #47 (iteration 20c, the e-mail address as the login and one-time codes; ADR-0017), on `email-login`. The review followed `AGENTS.md` in its full form: the code review skill at high effort, with finders for correctness and regressions, security, tests, and documentation, and the author agent's check of every finding against the code, trying to refute it. It is posted on the pull request as a comment review marked "Claude review" (review 5733822309), with one inline comment per finding. Ten findings, none refuted, two only partly confirmed; all ten are fixed, the second in part.

## Findings and fixes

1. **A sign-in by code could not complete a required password change** (confirmed). The session token now carries whether the sign-in was by code (`byCode`, the payload's `c`, kept through every reissue; tokens of before have none). Such a session sets a new password without the current one, as a reset link by mail would: the code proves the address. The session answers `currentPasswordRequired`; the web's password dialog shows the current-password field only when it is required, and says why it is not after a code. A session begun with a password needs the current one as before.
2. **Addresses of before 20c** (partly confirmed, partly fixed). An address that two users of before 20c share now names neither (`userByEmail` answers none), so no sign-in or code reaches one of them by chance, and the address counts as taken. The case of old addresses is not migrated: a read-only check of the preview on 2026-11-02 found its users `admin`, `<admin-account>` with one address in lower case, and `<demo-account>` without one, and no other installation of before 20c exists; ADR-0017 and the plan's risks record it.
3. **A code kept working after an admin changed the address, and verified the new address** (confirmed). A code now counts for the address it was mailed to only: the address is part of what its HMAC covers, so the code entered with another address is wrong.
4. **Code requests by others; the per-address count taken when the per-client limit refused** (partly confirmed). `takeCodeRequest` counts the client first and an address only for a request the client's limit lets through. The delay that requests by others can cause is inherent in codes by mail; the newest mail's code stays valid, which ADR-0017 and the plan's risks now say.
5. **No overall cap on code guesses** (confirmed). A third limit allows ten code requests per address a day (`CODE_REQUESTS_PER_ADDRESS_PER_DAY`), which bounds the guesses at an address's codes to fifty a day, about 1.8 % for a year of a persistent attack, while the user receives the mails that show it.
6. **The break-glass reset whoever held the configured address, and could need mail** (confirmed). It now resets an admin only and refuses a user who is no admin, and it verifies the reset admin's address. At every start, an admin who holds the configured address has it verified by configuration; a user who is no admin and holds it is left alone, with a warning.
7. **Users created without a mail transport could never sign in** (confirmed). Without mail, `POST /api/users` and a change of an address answer `503 MailUnavailable`, as a new address could never be verified; the web's user dialog names the refusal.
8. **`AGENTS.md` and decision H still described a username login** (confirmed). Both now name the verified e-mail address with a password or a code (ADR-0017); the secrets bullet of `AGENTS.md` names the user-supplied `.cache/preview-mail-credentials`.
9. **STARTTLS was required only with credentials** (confirmed). `smtp://` now always requires STARTTLS; `WEBARCHI_SMTP_ALLOW_PLAINTEXT`, which the configuration refuses with credentials, allows the smoke stack's Mailpit and a development server.
10. **The edit dialog required an address for a user without one; a duplicated schema; misplaced comments** (confirmed). The address is required when creating and for a user who has one; an empty field changes nothing. The routes share one `EmailAddress` schema built from `EMAIL_PATTERN` (`access/route-guards.ts`). The stacked comments of `bootstrap.ts` and `password.ts` are merged and moved to their functions.

## Changes

- `apps/app-api/src/access/session-token.ts`, `routes/session.ts`: `byCode` and `currentPasswordRequired`; the code bound to the user's address at issue and check; `takeCodeRequest`.
- `apps/app-api/src/access/codes.ts`: the address in the HMAC. `access/rate-limit.ts`: `CodeRequestLimits`, `createCodeRequestLimits`, `takeCodeRequest`, the day's limit. `server.ts`, `test/operations-app.ts`: the limits from one factory, the mailer for the user routes.
- `apps/app-api/src/access/bootstrap.ts`: the configured address verified for an admin, refused for a user who is no admin; the break-glass for an admin only, with its address verified. `access/store.ts`: an address shared by two users names neither. `access/route-guards.ts`: `EmailAddress`. `routes/users.ts`: `503 MailUnavailable` without mail.
- `apps/app-api/src/config.ts`, `mail/mailer.ts`: `WEBARCHI_SMTP_ALLOW_PLAINTEXT`, STARTTLS required otherwise. `infra/docker/docker-compose.test.yml`: the flag for Mailpit.
- `apps/web/src/session/ChangePasswordDialog.tsx`, `SessionGate.tsx`, `UserMenu.tsx`: `currentRequired`. `admin/UserDialog.tsx`: the address optional for a user without one, the no-mail refusal named. `packages/texts/src/en.ts`: the two texts. `packages/app-api-client`: regenerated.
- Tests: the token's `byCode` through a reissue; the reset after a code with a required change, and the password session's need for the current one; a code after a change of the address; the code limits' order and the day's limit; the user routes without mail; the bootstrap's verification of the configured address, its refusal of a user who is no admin, and the break-glass's verification; an address shared by two users of before 20c; STARTTLS refused without credentials; the configuration of the flag; the web's dialog after a code and the edit of a user without an address. `tests/gui/specs/session.spec.ts`: the first sign-in's change without the current password.
- Documents: ADR-0017 (the refinements and two consequences), the plan's section 9 (mail, the routes table, the limits, the bootstrap, decisions 9.3 and 9.5, two risks with the preview's checked users), `AGENTS.md`, decision H of `docs/development-agreements.md`, `docs/testing.md`.

## Archi sources

None.

## Validation

- `pnpm check` (generation, typecheck, lint, format, depcruise, 2632 unit tests in 231 files, 10 performance tests): clean.
- The stack run on the smoke stack under the machine-wide lock, with HealthyData at `origin/main` `7a96e79` (`pnpm healthydata:check`): 137 of 137 smoke steps and 112 of 112 GUI tests; the stack down afterwards.
- Read-only queries of the preview's PostgreSQL for its users, their levels, and the case of its one stored address; nothing written.
- Not performed: the preview rollout, which waits for the mail provider (decision 9.8).

## Known limitations and follow-up

- Codes asked by someone else delay a user by up to fifteen minutes; a user with a password is not affected.
- The case of addresses stored before 20c is not migrated; none exists on the preview.

The installation's values in this summary were replaced by placeholders on 2026-12-04 (#291).
