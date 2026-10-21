# Commit summary: review fixes of HealthyData authentication W1 to W3

## Scope

The fixes of the Claude review of pull request #25 (branch `feat/healthydata-auth-clients`, W1 to W3), which found ten points: five risks and five nits. The review was done by a separate Claude agent on the branch's worktree, because the code-review skill would have run in the HealthyData repository context of the session. Its main finding was checked against HealthyData's phase-1 guard (`src/auth/client-auth.guard.ts` on its local branch `feat/auth-phase-1`). Builds on `commit-summary-healthydata-auth-w1.md`, `-w2.md` and `-w3.md`.

## Changes

- **Finding 1, the mutation token grants `shapes:write` in HealthyData's phase 1.** A valid token adds `triples:transaction` and `shapes:write` to a bearer client on `POST /triples/transaction`. The app-api sends the token, so on that path decision 6.1 holds only without it.
  - **Code** (`apps/app-api/src/healthydata/client.ts`, `packages/semantic-install/src/healthydata.ts`, `install.ts`): with a credential, a transaction no longer needs the token. It is still sent while configured, as the brief asks. `MUTATION_TOKEN_MISSING` now means "neither token nor credential". HealthyData `main` refuses a transaction without the token with `403`, which stays `WritesDisabled`.
  - **Test fakes:** `memory-healthydata.ts` with `clients` (phase 1) needs no token for a transaction, and the token grants nothing. `fake-healthydata.ts` has `transactionsByCredential` and records the token of every transaction. `operations-app.ts` takes `credential: null`. `model-lifecycle.test.ts` splits its `WritesDisabled` test in three:
    - neither token nor credential against HealthyData before phase 1;
    - a credential without the token that such a HealthyData needs;
    - a delete on the credential alone against phase 1 (`204`).

    The full `pnpm check` caught the old test, which assumed that a write without the token always fails.
  - **Docs:** ADR-0015 and the plan (W4, section 8) say that the proof of decision 6.1 on the transaction path needs the app-api without its token. W4 proposes to remove `HEALTHYDATA_MUTATION_TOKEN` from the app-api in both stacks, already for the readiness run. That is for the user to confirm.
- **Finding 2, steps that stay green by skipping.** `expectedEnforcement` and `checkApplies` (`scripts/lib/healthydata-access.mjs`) make the enforcement steps required, so that a `/health` without the mode, or with `disabled`, fails:
  - the credential steps, once the contract snapshot has a bearer security scheme (W4 regenerates it from HealthyData's phase 1);
  - the certificate step, once the URL is `https`.

  Before that, a skipped step prints `SKIP` with its reason. It is recorded with `skipped: true` in `stack-smoke.json` and counted in the summary line.
- **Finding 3, an echoed client ID.** `credentialProblem` never shows an ID that fails HealthyData's rule. An ID with a `.` gets "give the ID alone", any other its length, since the operator may have pasted the whole `<id>.<secret>`.
- **Finding 4, Node before 24.5.** `trustStackRoot` checks that `tls.setDefaultCACertificates` exists:
  - over `http` it warns and goes on without the root;
  - over `https` it names the Node version it needs, or `NODE_EXTRA_CA_CERTS` as the alternative.
- **Finding 5, the probe's two timeouts.** The credentialed call of `probeHealth` gets what is left of the one deadline, so the probe stays within `HEALTHYDATA_TIMEOUT_MS`, below the compose health check's 5 s. The remaining time is rounded down to whole milliseconds, which `AbortSignal.timeout` requires; the new test found that.
- **Finding 6, the fake's shape rule.** `memory-healthydata.ts` and ADR-0015 call it an approximation of HealthyData's rule, which also knows the nodes of its cached shape model.
- **Finding 7:** `AGENTS.md` and development agreements §2 name `docs/testing.md` among the places of the smoke secrets.
- **Finding 8, the contract script.**
  - It uses `healthyDataEndpoint` (URL and root, no credential), so it no longer fails on a scripts' credential it does not need.
  - It takes `--ca <file>` next to `--url`.
- **Finding 9:** `rotate-client` skips the value of `--profile` when it looks for the client ID.
- **Finding 10, an actor IRI beyond ASCII.** It now goes as `x-on-behalf-of` in its URI form (RFC 3987 §3.1, the other characters percent-encoded as UTF-8) instead of stopping the app-api at start. Only an actor longer than 256 characters is a `ConfigError`.
- **A factual correction** of `commit-summary-healthydata-auth-w3.md`: `healthydata-access.test.mjs` had 11 tests, not 14. The pull request's description said 14 as well and is corrected.
- Documentation: ADR-0015, the plan (W1 "Built", W4, section 8), `docs/testing.md` (skips, `--ca`, Node 24.5), `AGENTS.md`, development agreements §2, `docs/todo.md`.

## Not fixed, with the reason

None of the ten findings is left open.

The removal of the app-api's token from the stacks is not done here. HealthyData `main` still needs it on the transaction, and the brief says to keep sending it while HealthyData accepts it. W4 proposes the removal, for the user to confirm.

## Validation

HealthyData `main` `988a33b`.

- New and changed unit tests:
  - `healthydata-client`: an ID with the secret after the dot, and the length message.
  - app-api config: the whole header value as the ID shows neither secret nor ID; the URI form of `https://example.org/dätä/`.
  - app-api client:
    - a transaction with the credential alone sends no token and commits against a phase-1 HealthyData;
    - a HealthyData before phase 1 answers `403`;
    - the probe's second call gets only what is left of the deadline.
  - installer:
    - replacing needs a token or a credential;
    - with the credential alone against phase 1, both calls go without a token.
  - `healthydata-access.test.mjs` (15):
    - the endpoint without a credential;
    - the Node check;
    - `expectedEnforcement`;
    - `checkApplies`, which skips, applies, and fails when the mode is expected but missing or disabled.
- `pnpm check`:
  - generators, typecheck, lint, formatting and architecture rules: green;
  - the unit tests found `model-lifecycle.test.ts` (above) to adapt;
  - after that, `pnpm format:check`, `pnpm test` and `pnpm test:performance`: green, with 190 test files and 2,296 tests, and the 10 performance tests.
- **Clean smoke stack** (`pnpm stack:test:down` and `pnpm stack:test:up`, 2026-10-21; no CI run in progress):
  - `pnpm smoke:integration`: 101/101 steps passed. The three enforcement steps printed `SKIP` with "not reported by HealthyData, not expected yet", and the summary line counted them.
  - `pnpm test:gui`: 103/103 passed (21.9 minutes).
- CI of the pull request before these fixes (run 39487665798): green.

## Known limitations

- As in the summaries of W1 to W3. The proof of decision 6.1 on the transaction path waits for the readiness run without the app-api's token (W4).
