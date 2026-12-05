# Commit summary: iteration 20, the review fixes of the preview rollout

## Scope

The fixes for the review of pull request #46 (the preview rollout of iteration 20; a compose change, so the full review of `AGENTS.md`), on branch `preview-rollout-20`. The finders of the code review skill took the lenses; the run came without its own verification, so the agent refuted every finding itself against the sidecar's log, the code, and the documents. Fifteen findings, none refuted; all fixed here, and one more found while fixing them.

## The findings and their fixes

| # | Finding | Fix |
|---|---------|-----|
| 1 | The ten-minute propagation wait does not cover the failure production's first attempt met: lego's check passed, and Let's Encrypt's validation from another vantage point still saw an older TXT value | The script retries a failed first certificate after `ACME_RETRY_DELAY` (five minutes by default) in its own process; a lagging node has caught up by then, as the immediate retry of production showed |
| 2 | The rollout's summary said production obtained the certificate, without the refused first attempt and the restart | The summary records the refusal, its message, the restart, and the fix (an earlier summary corrected because it was factually incorrect, as `AGENTS.md` allows) |
| 3 | A failed `lego run` exited the container, and Docker restarted it at once: a refusal on Let's Encrypt's side repeats without delay and can use up its five failed validations per name and hour | The retry with the delay replaces the exit; SIGTERM ends the wait cleanly. Tests: a run that fails once is retried after the delay; the sidecar stops cleanly while it waits |
| 4 | `docs/testing.md` said a DHCP reservation keeps the address, which does not exist yet | "a reservation on the router should keep it, as a new lease breaks the record" |
| 5 | The development plan's result still said the preview rollout is open and finding D1 stays open | The rollout of 2026-11-01 recorded, D1 closed, the planned two rollouts become one |
| 6 | Finding D1 was recorded as closed nowhere; ADR-0016 tied it to a second rollout that never came | Closed in the HealthyData authentication plan (both places) and in ADR-0016's note |
| 7 | `infra/docker/README.md` and the comment of `scripts/lib/preview-web.mjs` still gave the missing API of `<dns-provider-1>` as the reason for the delegation | The token's narrow scope, and the zone at `<dns-provider-2>` |
| 8 | The plan's section 2.7 and its risks still named `<dns-provider-1>` | Notes: at `<dns-provider-2>` since 2026-11-01, the delegation kept |
| 9 | No test tied the propagation wait to the sidecar's health window | A test reads the compose file: the window covers the wait with a minute's margin, and the wait exceeds lego's default |
| 10 | The wait was set with the deSEC variable, so another provider would silently lose it, and the script's header did not name it | `ACME_PROPAGATION_TIMEOUT`, handed to lego as `<PROVIDER>_PROPAGATION_TIMEOUT` of `ACME_DNS_PROVIDER`, in the header; a test checks that lego gets it |
| 11 | The summary's validation named no checks that were not performed and did not establish that the smoke tests are unaffected | Both stated: the smoke stack has no ACME sidecar |
| 12 | `docs/todo.md` still asked the user to change `AGENTS.md`'s bullet on HealthyData's secrets, which already says what it should | The bullet removed |
| 13 | The summary said the plan named the earlier address; it was `docs/todo.md` and `commit-summary-preview-on-lan.md` | Corrected |
| 14 | The rewritten next step dropped what is known of the two load-sensitive tests | The jobs, the deadline, and the load restored |
| 15 | ADR-0016's note did not record that the challenge zone is an insecure delegation and that a CAA record with the account is the mitigation | Recorded, the CAA record recommended |

**Found while fixing:** the ACME test's check that no `sleep 86400` is left behind looked at every process on the machine, and the preview's own sidecar, a container on the same machine since the rollout, sleeps as root: the test failed here, and CI's checks job on this machine would have failed on `main` from the rollout on. The check counts the test user's processes only.

## Changes

- `infra/docker/pki/acme-issue-and-renew.sh`: `ACME_PROPAGATION_TIMEOUT` and `ACME_RETRY_DELAY`, the header, the retry loop with an interruptible wait.
- `infra/docker/docker-compose.preview.yml`: `ACME_PROPAGATION_TIMEOUT: '600'` instead of `DESEC_PROPAGATION_TIMEOUT`, the comment.
- `scripts/lib/acme-sidecar.test.mjs`: the stub records the provider's variable and fails runs on request; four tests (the variable, the retry, SIGTERM while waiting, the health window); the leftover check per user. `scripts/lib/preview-web.mjs`: its comment.
- Documents: `docs/testing.md`, `infra/docker/README.md`, `docs/end-user-authentication-plan.md`, `docs/healthydata-authentication-plan.md`, `docs/adr/0016-end-user-authentication-and-https.md`, `docs/development-plan.md`, `docs/todo.md`, `commit-summary-iteration20-preview-rollout.md`.

## Archi sources

None.

## Validation

- `vitest run scripts/lib/acme-sidecar.test.mjs`: eight tests pass, the four new ones included, with the preview's sidecar running on the same machine. `sh -n` on the script; `shellcheck` reports only an older note on a line this change does not touch. `eslint`, `pnpm format:check`: clean.
- Not performed: the smoke suite and the GUI tests (the smoke stack has no ACME sidecar), and a new preview update: the running sidecar has its certificate, and the retry and the provider variable take effect at the next first issuance; the update after the merge rebuilds the sidecar with them, which keeps the certificate in its volume.

## Known limitations and follow-up

- A failure that persists (a wrong record, a token without the policy) is retried every five minutes until a person fixes it; Let's Encrypt then answers its rate limit after five refusals in an hour, visible in the sidecar's log.
- The web still waits for the sidecar to be healthy before it starts; a first certificate that takes longer than the health window leaves `pnpm stack:preview:update` failed until it is run again, as `docs/testing.md` says.

The installation's values in this summary were replaced by placeholders on 2026-12-04 (#291).
