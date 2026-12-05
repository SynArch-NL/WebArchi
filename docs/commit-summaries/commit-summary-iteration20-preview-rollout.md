# Commit summary: iteration 20, the preview rollout

## Scope

The preview rollout of iteration 20 (ADR-0016; the plan's section 2.8 and workset 10), on 2026-11-01, on branch `preview-rollout-20` from `main` at `3c203dd` (the merge of pull request C): one rollout for pull requests A and B, which were both merged before it, bringing HTTPS on the public name, the login, the first admin, and the owner grants together. With it: the ACME sidecar's longer wait for deSEC's propagation, found by the rehearsal, and the documents brought to the zone's move from `<dns-provider-1>` to `<dns-provider-2>`.

## Before the rollout

- The user moved `<domain>` from `<dns-provider-1>` to `<dns-provider-2>` (with the DNSSEC of `<dns-provider-2>`, its DS record published at the registry next to the old one of `<dns-provider-1>` during the switch) and created the records at `<dns-provider-2>`: `A <preview-label>` to `<lan-address>` (the machine's address on the local network now, given by DHCP; `docs/todo.md` and `commit-summary-preview-on-lan.md` had named another), `NS acme` to `ns1.desec.io` and `ns2.desec.org`, and `CNAME _acme-challenge.<preview-label>` to `_acme-challenge.<preview-label>.acme.<domain>`. `<dns-provider-2>` has a DNS API, but the delegation to deSEC is kept: deSEC's token can be limited to the one record, while the API of `<dns-provider-2>` takes the account's credentials. `<dns-provider-2>` offers no DS record type for a delegated subzone, so `acme.<domain>` is an insecure delegation under the signed `<domain>`, which Let's Encrypt accepts.
- The user created the deSEC zone `acme.<domain>` and, with a helper the agent wrote outside the repository, a token whose RRset policies allow writing the TXT record `_acme-challenge.<preview-label>` only (deSEC's web interface has no policies); the helper wrote `.cache/preview-dns-credentials` (mode `0600`). No secret passed through the chat.
- Checked in public DNS (Cloudflare, Google, Quad9) and through the local network's resolver: the delegation to `<dns-provider-2>`, DNSSEC validation, the A record, the CNAME, and the delegation to deSEC.
- Kept: the dataset fingerprint `{"count":41581,"highest":"42628","hash":"ad8520e5…"}`, the four models (API AI Test, Archisurance, RSO NL referentie-architectuur, Sleutelnet EA), and a dump of the preview's database (`pg_dump -Fc`, read only) in `.cache/backups/` as a safety net.

## The rollout

1. **The rehearsal against Let's Encrypt's staging CA** (`ACME_SERVER=staging`): the first `pnpm stack:preview:update` ended with the ACME sidecar unhealthy. lego wrote the challenge record at deSEC with the new token, but waits for every authoritative nameserver, and deSEC's second nameserver (`ns2.desec.org`) followed the first a minute or two behind: lego's default of two minutes ran out. The web did not start meanwhile (it waits for the sidecar), so the preview was unreachable for about five minutes; the app-api and HealthyData had already been updated. The sidecar's restart obtained the staging certificate on its next try. **Fix:** `DESEC_PROPAGATION_TIMEOUT: '600'` in the sidecar's environment, within its health window (180 s start and twenty checks of 30 s). The second update with it brought the web up with the staging certificate.
2. **Production:** the staging line removed, `pnpm stack:preview:update` again. The sidecar's first attempt passed lego's own check of the nameservers after 18 seconds, but Let's Encrypt refused it: "During secondary validation: Incorrect TXT record ... found", a deSEC node answering one of Let's Encrypt's other vantage points still had an older value. The script exited and Docker restarted it at once; the next attempt obtained the certificate (issuer `YE1`, valid until 2027-01-30) after a wait of two and a half minutes, installed it, and the web's watcher reloaded nginx within its 30-second interval. The web served the staging certificate until then, without a gap. That failure used one of Let's Encrypt's five failed validations per name and hour, and a loop of immediate restarts could have used them all: the review of pull request #46 found it in the sidecar's log, and its fixes space the retries (`commit-summary-iteration20-preview-rollout-review-fixes.md`).

## After the rollout

- `https://<preview-name>:5273/` answers `200` with the certificate verified against the system's trust store; plain HTTP on the port is redirected (`301`); `Strict-Transport-Security: max-age=86400` comes for the name and not for `localhost`; `/api/models` and `/api/session` answer `401` without a session.
- `pnpm healthydata:check preview`: HealthyData runs `origin/main` (`7a96e79`); the preview's earlier `edf0f0c` is replaced.
- The access subjects, read through HealthyData with the test scripts' certificate: one user, `admin`, level `admin`, created by `actor/system` (the password in `.cache/preview-admin-password`, `mustChangePassword` set), and four `owner` grants given by `actor/system`, one on each of the four models (decision 5.10).
- The fingerprint after: `{"count":41951,"highest":"43004","hash":"0a1bea65…"}`. The 370 triples added are exactly the difference in count, so nothing of before was removed: 162 under `ns/shapes#` and 12 blank nodes (the access shapes), 156 under `ns/access` (the vocabulary), 3 of the registry, 8 of the user, 5 of its credential, and 24 of the four grants. Six triple IDs between were written and replaced again (the registry's lock).
- The app-api reports the revision `3c203dd-dirty`, as this branch's changes were in the working tree; the next update after the merge reports a clean one.

## Changes

- `infra/docker/docker-compose.preview.yml`: `DESEC_PROPAGATION_TIMEOUT: '600'` for the ACME sidecar; the comment on why the challenge is delegated (the token's narrow scope rather than the missing API of `<dns-provider-1>`).
- `docs/testing.md` (the preview's certificate: `<dns-provider-2>`, the address, the reason for the delegation), `docs/adr/0016-end-user-authentication-and-https.md` (a note under its status), `docs/end-user-authentication-plan.md` (decision 5.4's note), `docs/todo.md` (the rollout done, the user's steps, the next step).

## Archi sources

None.

## Validation

- The rollout's checks above, on HealthyData `main` `7a96e79`.
- Not performed for this commit: the smoke suite and the GUI tests (the smoke stack has no ACME sidecar and takes its web certificate from its own CA, so neither the compose change nor the documents touch it), and the app-api and web suites (no code of theirs changed). The ACME sidecar's tests ran with the review fixes (`commit-summary-iteration20-preview-rollout-review-fixes.md`).

## Known limitations and follow-up

- The user's first login: sign in as `admin` with the password from `.cache/preview-admin-password`, change it, create a second admin, and share or hand over the models in "Access...".
- The old DS record of `<dns-provider-1>` (key `<key-tag>`) still stands at the registry next to the one of `<dns-provider-2>`; it does not hinder validation and goes once no resolver remembers the nameservers of `<dns-provider-1>` (`<dns-provider-2>`, or its support on request).
- A DHCP reservation on the router should keep `<lan-address>`; until it exists, a new address breaks the A record.
- Optional hardening: a CAA record `<preview-label> CAA 0 issue "letsencrypt.org;accounturi=https://acme-v02.api.letsencrypt.org/acme/acct/<account-id>"` binds issuance for the name to the preview's Let's Encrypt account, which also covers the unsigned ACME zone.

The installation's values in this summary were replaced by placeholders on 2026-12-04 (#291).
