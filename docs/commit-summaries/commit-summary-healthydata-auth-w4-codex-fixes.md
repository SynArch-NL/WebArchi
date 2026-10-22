# Commit summary: HealthyData authentication W4, fixes of Codex's review

## Scope

The fixes of Codex's review of pull request #27 (at `6c22040`, 2026-10-21, posted under the account SynArch-NL), on branch `feat/healthydata-auth-contract`. The user judged both findings valid. The branch is first rebased onto `feat/healthydata-auth-clients` at `c5e14bd`, which holds the fixes of Codex's review of #25 (`8ed6fca`, `commit-summary-healthydata-auth-w1-w3-codex-fixes.md`) and a fix of a race in the probe's deadline test (`c5e14bd`, `commit-summary-healthydata-auth-w1-w3-probe-test.md`) that made `pnpm check` fail on a busy machine.

## Changes

1. **[P2] The supported Node version and the `https` defaults** (`scripts/lib/healthydata-access.mjs:25`). W4 makes `https` the default of the scripts, and on Node 24.0 to 24.4 `trustStackRoot` cannot trust the stack's root at run time, so `pnpm smoke:integration`, `pnpm healthydata:contract` and the storage measurement stopped there; the advertised `NODE_EXTRA_CA_CERTS` did not help. Fixed on #25 by the user's decision: Node 24.5 or later is required (`engines` `>=24.5`, `.nvmrc` `24.22`), and the message names that requirement only. Here the rebase keeps W4's `https` defaults with that requirement; `docs/testing.md` says that the scripts stop with it over `https`, the default since W4. The conflicts of the rebase (ADR-0015 on the rotation, `docs/testing.md` on Node, `docs/todo.md` on the branch's base) were resolved by keeping both changes.
2. **[P3] The storage measurement without the token** (`docs/testing.md`, "Storage measurements"): the scenario `fill` renames through `POST /triples/transaction` with the scripts' credential alone, as `measure-storage.mjs` does since W4; the reports of earlier measurements keep their context.

No Archi source was ported.

## Validation

- The rebased branch: `scripts/lib/healthydata-access.mjs` has W4's `https` defaults and #25's checks (`acceptedSecret`, the client ID refused without showing it, the Node 24.5 message); its tests expect both.
- `pnpm check` under the machine's smoke lock before this commit, on the rebased branch.
- No stack run: no behaviour of the stacks changed; the readiness run on `a605148`, before the rebase (`commit-summary-healthydata-auth-w4-readiness.md`, HealthyData `06a295b`), stands, as the rebase adds only #25's changes to the scripts on the host and to the preview's secrets file, which the smoke stack's path does not use apart from the ID check.

## Known limitations and follow-up

As in `commit-summary-healthydata-auth-w4.md`. The commit hashes of W4 changed with the rebase: `a605148` is now `3a09b1c`, `99e0186` is `6f95888`, `e9dae5c` is `ecdc8a5`, and `6c22040` is `5dae8b6`; the readiness summary and the pull request name the hashes of the run, before the rebase.
