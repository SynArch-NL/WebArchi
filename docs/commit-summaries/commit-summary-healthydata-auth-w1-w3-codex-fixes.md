# Commit summary: HealthyData authentication W1 to W3, fixes of Codex's review

## Scope

The fixes of Codex's review of pull request #25 (at `01662fe`, 2026-10-21, posted under the account SynArch-NL), on branch `feat/healthydata-auth-clients`. The user judged its three new findings (two [P2], one [P3]) valid and decided on the third: WebArchi requires Node 24.5 or later. W4 (pull request #27) is rebased onto this commit and takes the same requirement for its `https` defaults.

## Changes

1. **[P2] A client ID that holds the whole credential is never shown** (`scripts/lib/healthydata-access.mjs`, `healthyDataAccess('test')`). With `WEBARCHI_SMOKE_HEALTHYDATA_CLIENT_ID=webarchi-smoke.<secret>` and no secret variable, the error "must be set for client …" printed the whole value before `ClientCredential` could redact it, at the load of the smoke suite and the storage measurement. The ID is now checked against HealthyData's rule first, and a failing one is refused with `credentialProblem`'s message, which never shows it. The fixed smoke secret is looked up as an own property only, so a name such as `constructor` is no client with a smoke secret.
2. **[P2] The scripts keep a secret that HealthyData accepts during a rotation** (`scripts/lib/healthydata-clients.mjs`, `healthydata-access.mjs`). `rotate-client` writes `[old, new]` before the update that gives HealthyData the new hash, and the scripts on the host sent the newest at once: refused (`401`) until HealthyData was recreated, and for good when the update failed. They now send `acceptedSecret`, the oldest secret of the file, which HealthyData accepts at every step, since a secret leaves the file only after HealthyData was given the newest; once the rotation retires the old one, the new one is the only one. The services of the stack keep getting the newest (`currentSecret`), in the same update that gives HealthyData its hash.
3. **[P3] Node 24.5 or later, consistently**, the user's decision of 2026-10-21. `trustStackRoot` needs `tls.setDefaultCACertificates`, which Node 24.5 introduced, and the alternative it offered, starting with `NODE_EXTRA_CA_CERTS`, did not get past that check. Now `engines` in `package.json` is `>=24.5` (pnpm refuses an older Node at install), `.nvmrc` is `24.22` (the version CI runs; `24` let `nvm` keep an older 24 installed), the error over `https` names the requirement and no longer offers `NODE_EXTRA_CA_CERTS`, and README and `docs/testing.md` say 24.5. Over `http` an older Node still reaches a stack with a warning, as the root is optional there.
- **Documentation:** `infra/docker/README.md` and ADR-0015 (which secret the scripts send during a rotation), `docs/testing.md` and `README.md` (Node 24.5), `docs/todo.md`.

No Archi source was ported.

## Validation

- Unit tests: `scripts/lib/healthydata-access.test.mjs`: the whole `<id>.<secret>` given as the ID, with and without a secret variable, refused without the secret or the ID in the message; `constructor` as an ID refused as a client without a smoke secret; a rotation of `webarchi-smoke` whose update fails after its first step leaves the scripts on the old secret, and after the last step they send the new one; the Node check's message names 24.5 and the requirement and no longer `NODE_EXTRA_CA_CERTS`. `scripts/lib/healthydata-clients.test.mjs`: `acceptedSecret` is the oldest, and refuses an empty list.
- `pnpm check` under the machine's smoke lock before this commit.
- No stack run: the change concerns the scripts on the host before they call a stack, the preview's secrets file and documentation; the stacks' configuration is unchanged. The readiness run of W4 (`commit-summary-healthydata-auth-w4-readiness.md` on #27, HealthyData `feat/auth-phase-1` at `06a295b`) ran the smoke stack's path of `healthyDataAccess`, which this change keeps for a valid ID.

## Known limitations and follow-up

- `rotate-client` itself was not run against the preview, which stays untouched until the user's approval.
- `.nvmrc` names a minor version now; raise it with Node updates (the backlog's switch to Node 26 LTS).
