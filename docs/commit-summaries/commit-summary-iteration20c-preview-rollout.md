# Commit summary: iteration 20c, the preview rollout

## Scope

The preview rollout of iteration 20c (ADR-0017; workset F1), on 2026-11-02, on `email-login` restarted from `main` at `1cf0000` (the merge of pull request #47, which the user merged). With it: the documents of the Microsoft 365 setup with what the setup needed on a headless host, and the stack script's closing line about the first admin, which still named `admin` and its password file. The installation's own values (its names, addresses, tenant, and mailboxes) stay outside the repository, in the git-ignored files under `.cache/` and the user's own notes.

## Before the rollout

- The user gave every existing user of the preview its final address under iteration 20 (checked read-only: all in lower case and unique, so the lookup of iteration 20c finds them), created the sender's shared mailbox, the app registration, its service principal in Exchange Online with the scope to that mailbox, and `.cache/preview-mail-credentials` (mode `0600`, checked by its keys only). No secret passed through the chat.
- On the host, for the user: PowerShell 7 in the user's own folder (checked against the release's SHA-256) with ExchangeOnlineManagement, Microsoft.Graph.Authentication, and Microsoft.Graph.Applications. The first `New-ServicePrincipal` answered `AADServicePrincipalNotFound` with the registration's Object ID; the service principal's, from `Get-MgServicePrincipal`, was the one to give.
- The file passed `previewMailEnv` as an update reads it; Entra issued a token for the client credentials (no roles in it, as Exchange Online checks the scope at the send); Microsoft Graph accepted a test send as the sender mailbox to the user (`202`) and refused one as another mailbox of the tenant (`403 ErrorAccessDenied`), so the scope holds.
- Kept: the dataset fingerprint (`pnpm healthydata:fingerprint`), HealthyData `origin/main` `7a96e79`, and a dump of the preview's database (`pg_dump -Fc`, read only, mode `0600`) in `.cache/preview-backup/`.

## The rollout

`pnpm stack:preview:update`, once, without an error: HealthyData stayed on `7a96e79`, the installer added the access vocabulary's and shapes' changes of iteration 20c, and the app-api, the web, and the sidecars came up healthy.

## After the rollout

- The app-api: "webarchi app-api ready" with `mail: microsoft-graph as <sender>` and the configured first admin's address; at start "… is verified by configuration (WEBARCHI_BOOTSTRAP_ADMIN_EMAIL)", as the first admin held the configured address unverified.
- The web: the preview's name on `:5273` answers `200` with the certificate verified for it, `/api/health` `200`, `/api/session` and `/api/models` `401` without a session, and `Strict-Transport-Security` for the name; nginx's `real-ip.conf` trusts `net-web`'s gateway with `real_ip_recursive on`.
- The mail: `POST /api/session/code` for a user's address answered `202`, and the app-api logged "a sign-in code was mailed": the first code through Microsoft 365.
- The users: the first admin verified by configuration; the others verify their addresses at their first sign-in, with the mailed code.
- The fingerprint after: the triples added are exactly the access vocabulary's new term `emailVerifiedAt` with its rewritten comments, the shapes of the address and its verification, the first admin's rewritten record with `emailVerifiedAt`, and the registry's lock; nothing of before was lost.
- The app-api reports a `-dirty` revision, as `docs/todo.md` had changed in the working tree before the build; the next update after this commit's merge reports a clean one.

## Changes

- `scripts/stack.mjs`: the closing line names the first admin's address (the preview's `ADMIN_EMAIL`, the smoke stack's `SMOKE_ADMIN_EMAIL`).
- `docs/testing.md`, "The mail through Microsoft 365": PowerShell 7 on a headless host with its modules and the device code sign-in, separate sessions for Exchange Online and Microsoft Graph, the shared mailbox by `New-Mailbox -Shared`, the secret's Value rather than its Secret ID and a way to put a new one straight into the file with `Add-MgApplicationPassword`, the service principal's Object ID by `Get-MgServicePrincipal` (and `New-MgServicePrincipal` when there is none) against `AADServicePrincipalNotFound`, and a send as the proof of the scope.
- `docs/todo.md`: the rollout done, the user's next steps.

## Archi sources

None.

## Validation

- The rollout's checks above, on HealthyData `main` `7a96e79`.
- `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, and the scripts' unit tests: clean. Not run: the smoke suite and the GUI tests, as no code of the app-api, the web, or the suites changed and the stack script's change is one line of output, which the smoke suite does not read.

## Known limitations and follow-up

- The users' first sign-ins with a mailed code, which verify their addresses.
- With the publication behind a proxy on the host: `PUBLIC_WEB_URL` in `.cache/preview-mail-credentials` and an update, so that the code mails name the address on 443.
- The client secret expires; its renewal is in `docs/testing.md`.
