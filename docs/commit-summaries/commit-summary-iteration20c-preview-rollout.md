# Commit summary: iteration 20c, the preview rollout

## Scope

The preview rollout of iteration 20c (ADR-0017; workset F1), on 2026-11-02, on `email-login` restarted from `main` at `1cf0000` (the merge of pull request #47, which the user merged). With it: the documents of the Microsoft 365 setup with what the setup needed on this machine, and the stack script's closing line about the first admin, which still named `admin` and its password file.

## Before the rollout

- The user set the final addresses in the preview under iteration 20 (`admin` `info@synarch.nl`, `adminjip` `jipfransen@synarch.nl`, `demo` `demo@synarch.nl`; checked read-only: all in lower case and unique, so the lookup of iteration 20c finds them), created the shared mailbox `webarchi@synarch.nl`, the alias `demo@synarch.nl`, the app registration, its service principal in Exchange Online with the scope to the shared mailbox, and `.cache/preview-mail-credentials` (mode `0600`, checked by its keys only). No secret passed through the chat.
- On this machine, for the user: PowerShell 7.6.9 in `~/.local` (checked against the release's SHA-256), ExchangeOnlineManagement 3.10.1, Microsoft.Graph.Authentication and Microsoft.Graph.Applications 2.41.2. The first `New-ServicePrincipal` answered `AADServicePrincipalNotFound` with the registration's Object ID; the service principal's, from `Get-MgServicePrincipal`, was the one to give.
- The file passed `previewMailEnv` as an update reads it; Entra issued a token for the client credentials (no roles in it, as Exchange Online checks the scope at the send); Microsoft Graph accepted a test send as `webarchi@synarch.nl` to the user (`202`) and refused one as `info@synarch.nl` (`403 ErrorAccessDenied`), so the scope holds.
- Kept: the dataset fingerprint `{"count":42054,"highest":"43250","hash":"3f0d0d08…"}`, HealthyData `origin/main` `7a96e79`, and a dump of the preview's database (`pg_dump -Fc`, read only, mode `0600`, 21 tables of data) in `.cache/preview-backup/20261102T203110Z-before-iteration20c.dump`.

## The rollout

`pnpm stack:preview:update`, once, without an error: HealthyData stayed on `7a96e79`, the installer added the access vocabulary's and shapes' changes of iteration 20c, and the app-api, the web, and the sidecars came up healthy.

## After the rollout

- The app-api: "webarchi app-api ready" with `mail: microsoft-graph as webarchi@synarch.nl` and `bootstrapAdminEmail: info@synarch.nl`; at start "info@synarch.nl is verified by configuration (WEBARCHI_BOOTSTRAP_ADMIN_EMAIL)", as `admin` held the configured address unverified.
- The web: `https://webarchi-preview.synarch.nl:5273/` answers `200` with the certificate verified for the name, `/api/health` `200`, `/api/session` and `/api/models` `401` without a session, `Strict-Transport-Security: max-age=86400`; nginx's `real-ip.conf` holds `set_real_ip_from 10.231.18.1`, `real_ip_header X-Forwarded-For`, and `real_ip_recursive on`.
- The mail: `POST /api/session/code` for `jipfransen@synarch.nl` answered `202`, and the app-api logged "a sign-in code was mailed": the first code through Microsoft 365.
- The users: `admin` verified; `adminjip` and `demo` verify their addresses at their first sign-in, with the mailed code.
- The fingerprint after: `{"count":42068,"highest":"43277","hash":"a28f90aa…"}`. The 27 triple IDs above the earlier highest are the access vocabulary's new term `emailVerifiedAt` with its rewritten comments (8), the shapes of the address and its verification (7), `admin`'s rewritten record with `emailVerifiedAt` (10), and the registry's lock (3, of which one replaced); net 14 more triples, and nothing of before was lost.
- The app-api reports the revision `1cf0000-dirty`, as `docs/todo.md` had changed in the working tree before the build; the next update after this commit's merge reports a clean one.

## Changes

- `scripts/stack.mjs`: the closing line names the first admin's address (the preview's `ADMIN_EMAIL`, the smoke stack's `SMOKE_ADMIN_EMAIL`), and says that the password file serves only while no user exists.
- `docs/testing.md`, "The mail through Microsoft 365": PowerShell 7 on this machine with its modules and the device code sign-in, separate sessions for Exchange Online and Microsoft Graph, the shared mailbox by `New-Mailbox -Shared`, the secret's Value rather than its Secret ID and the way to put a new one straight into the file with `Add-MgApplicationPassword`, the service principal's Object ID by `Get-MgServicePrincipal` (and `New-MgServicePrincipal` when there is none) against `AADServicePrincipalNotFound`, and the send as the proof of the scope.
- `docs/todo.md`: the rollout done, the user's next steps.

## Archi sources

None.

## Validation

- The rollout's checks above, on HealthyData `main` `7a96e79`.
- `pnpm lint`, `pnpm format:check`, `pnpm typecheck`, and the scripts' 259 unit tests (24 files): clean. Not run: the smoke suite and the GUI tests, as no code of the app-api, the web, or the suites changed and the stack script's change is one line of output, which the smoke suite does not read.

## Known limitations and follow-up

- The user's first sign-ins: `adminjip` with `jipfransen@synarch.nl` and a mailed code (its password then signs in without one), and `demo` likewise; `admin` (`info@synarch.nl`) signs in with its password.
- With the publication behind Caddy: `PUBLIC_WEB_URL=https://webarchi-preview.synarch.nl` in `.cache/preview-mail-credentials` and an update, so that the code mails name the address on 443.
- The client secret expires; its renewal is in `docs/testing.md`.
