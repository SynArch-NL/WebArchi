# Commit summary: iteration 20c, workset E8, the preview's mail through Microsoft 365

## Scope

Workset E8 of iteration 20c (ADR-0017), on `email-login` in pull request #47, after the user's decision of 2026-11-02 on the preview's mail provider (decision 9.8): Microsoft 365, the tenant of `<tenant-domain>`. Exchange Online no longer takes SMTP with a password, so the app-api gets a second transport, Microsoft Graph, beside SMTP. The user also named the addresses: the first admin `<first-admin-address>`, `<admin-account>` as `<personal-address>`, which it already holds (checked read-only), and `<demo-account>` as `<demo-address>`, an alias the user makes later.

The transports stay generic for any installation: SMTP serves every provider with a relay, Microsoft Graph a Microsoft 365 tenant, and a provider with only an API of its own would be one more transport behind the `Mailer` interface.

## Changes

- `apps/app-api/src/config.ts`: `MailConfig` is `SmtpMailConfig` or `GraphMailConfig`, told apart by `transport`. Microsoft Graph comes from `WEBARCHI_MAIL_GRAPH_TENANT_ID` (a GUID or the tenant's domain), `WEBARCHI_MAIL_GRAPH_CLIENT_ID` (a GUID), and `WEBARCHI_MAIL_GRAPH_CLIENT_SECRET_FILE`, with `WEBARCHI_MAIL_FROM` as the sender's mailbox and `WEBARCHI_PUBLIC_WEB_URL`; all of them together, never beside `WEBARCHI_SMTP_URL`. The secret's file alone is harmless, as a stack mounts its secret always.
- `apps/app-api/src/mail/graph.ts` (new): the client credentials grant at Entra (scope `https://graph.microsoft.com/.default`), the token kept in memory until two minutes before its expiry, `POST /users/{sender}/sendMail` with the plain-text message and no copy in Sent Items, a token that Graph refuses bought again once, the secret read from its file at every token request, and the refusals as `GraphMailError` with the status and code but never the secret or the token. `mailer.ts`: `createSmtpMailer` takes the SMTP configuration. `server.ts`: the mailer by transport; the start log names `microsoft-graph as <sender>`.
- `scripts/lib/preview-mail.mjs`: `.cache/preview-mail-credentials` takes `GRAPH_TENANT_ID`, `GRAPH_CLIENT_ID`, `GRAPH_CLIENT_SECRET`, and `MAIL_FROM`, or the SMTP relay's keys, never both; an incomplete or malformed set is refused for up and update.
- `infra/docker/docker-compose.preview.yml`: the Graph variables for the app-api and the client secret as the Compose secret `mail_graph_client_secret`.
- Tests: `apps/app-api/test/graph-mailer.test.ts` (new; the grant and the message as sent, the token kept and bought again near its expiry with a rotated secret, the second token after a refusal and the give-up after it, the refusals by their codes without the secret or the token, a token answer without its value); `config.test.ts` (Graph read, and refused incomplete, malformed, or beside SMTP; the SMTP tests narrowed to their transport); `mailer.test.ts` (the transport field); `scripts/lib/preview-mail.test.mjs` (the Graph keys, their refusals, and the compose file taking every mail variable, the secrets as files).
- Documents: `docs/testing.md` ("The mail through Microsoft 365" in the preview stack, with the shared mailbox, the app registration without an API permission in Entra, the scope by RBAC for Applications in Exchange Online PowerShell, the file, and the secret's rotation; the end users' table; the app-api's settings with the scope of each transport), ADR-0017 and the plan's section 9 (decision 9.8 taken, the two transports, workset E8), the development plan's iteration 20c, `docs/todo.md`.

## Archi sources

None.

## Validation

- `pnpm check`: generation, typecheck, lint, format, and depcruise clean; 2641 of 2642 unit tests passed. The one failure was the load-sensitive deadline test of `apps/app-api/test/healthydata-client.test.ts` (already noted in `docs/todo.md`), which passes alone (28 of 28). The 10 performance tests pass on their own run.
- Not run: the stack run. The smoke stack still sends through SMTP to Mailpit, its compose file is unchanged, and the Graph transport is not reachable from it; the CI run of the pull request runs the smoke suite and the GUI tests on the smoke stack with HealthyData `main`.
- Read-only checks: the preview's stored address of `<admin-account>` is `<personal-address>`; SPF, DKIM, and DMARC of `<tenant-domain>` (public DNS).

## Known limitations and follow-up

- Microsoft Graph was tested against a fake Entra and Graph only; the first real send is the preview's rollout, once the user has made the app registration and its scope.
- The client secret expires (at most after 24 months); a certificate credential instead of the secret is possible later without a change of the design.
- The SMTP transport authenticates with a user and a password only, not with OAuth 2.0 (XOAUTH2); a provider that requires that for SMTP is served through its API instead.

The installation's values in this summary were replaced by placeholders on 2026-12-04 (#291).
