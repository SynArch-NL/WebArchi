# Commit summary: iteration 20c, workset E3, mail

## Scope

Workset E3 of iteration 20c (the e-mail address as the login and one-time codes; the plan's section 9, ADR-0017), on `email-login`: the app-api can send mail, the smoke stack catches it, and the preview reads its first admin's address and an optional relay. Nothing sends yet; the one-time codes of E4 are the first messages.

## Changes

- `apps/app-api/package.json`: `nodemailer` 10 (MIT-0, no dependencies of its own, its own types).
- `apps/app-api/src/config.ts`: `WEBARCHI_BOOTSTRAP_ADMIN_EMAIL` (an address in lower case) and the mail: `WEBARCHI_SMTP_URL` (`smtp://` or `smtps://`, refused with credentials in it), `WEBARCHI_SMTP_USER` with `WEBARCHI_SMTP_PASSWORD_FILE` (the file alone means no authentication, so a stack may mount its secret always), `WEBARCHI_MAIL_FROM` and `WEBARCHI_PUBLIC_WEB_URL` (required with a transport); `EMAIL_PATTERN`.
- New `apps/app-api/src/mail/mailer.ts`: `createSmtpMailer` (plain text, timeouts of 15 s, the password read from its file at every send, STARTTLS required with credentials), `NO_MAILER` (every send refused with `MailUnavailable`), `recordingMailer` for the tests. `access-error.ts` and `route-guards.ts`: `EmailTaken` (409) and `MailUnavailable` (503). `server.ts` creates the mailer, gives it to the session routes, and logs the transport and the first admin's address at start; `routes/session.ts` takes it as a dependency.
- `infra/docker/docker-compose.test.yml`: Mailpit `v1.33.0` (`axllent/mailpit`), its API and web interface on `127.0.0.1:8026` and its SMTP port on `127.0.0.1:1026`, on the new network `net-mail` (`10.231.19.0/24`, not internal as Mailpit publishes ports); the app-api waits for it and gets the transport, the sender, the web, and the first admin's address `admin@webarchi-smoke.test`.
- `infra/docker/docker-compose.preview.yml`: the app-api's mail variables and the relay's password as the Compose secret `smtp_password` at a fixed path (every password variable of a compose file is a stack variable or a secret's file, as `healthydata-database.test.mjs` checks), from the new `scripts/lib/preview-mail.mjs`, which reads `.cache/preview-mail-credentials` (`ADMIN_EMAIL` required to start the preview, the relay optional and complete or absent); `scripts/stack.mjs` passes them. `scripts/lib/app-api-secrets.mjs`: `SMOKE_ADMIN_EMAIL`, `SMOKE_MAIL_DOMAIN`.
- Tests: `apps/app-api/test/config.test.ts` (three tests: no transport by default; a complete one with the address in lower case; seven refusals), new `apps/app-api/test/mailer.test.ts` (four tests against a small SMTP server of the test's own: refused without a transport, a plain-text message with its sender and recipient, credentials refused to a server without STARTTLS, the recording mailer), new `scripts/lib/preview-mail.test.mjs` (four tests: the file and the address required, the address alone, a complete relay, the refusals), `scripts/lib/app-api-secrets.test.mjs` (the smoke admin's address and the transport equal in the compose file); the test app (`operations-app.ts`) gives the session routes a recording mailer.
- `docs/testing.md`: Mailpit among the services, the first admin's address and the mail per stack, the app-api's new variables, the development app-api's mail to Mailpit.

## Archi sources

None.

## Validation

- `vitest run apps/app-api`: 637 tests in 60 files pass; the scripts' new and changed tests pass; `pnpm --filter @webarchi/app-api typecheck`, `eslint` on the changed files, `pnpm format:check`: clean. `docker compose config` of both stacks with every required variable set (an empty relay password included): valid.
- Not performed yet: Mailpit on a running stack (the smoke runs of E5 use it).

## Known limitations and follow-up

- The preview cannot be updated after the merge until `.cache/preview-mail-credentials` holds `ADMIN_EMAIL` (the stack script says so); the relay waits for the user's provider (decision 9.8).
