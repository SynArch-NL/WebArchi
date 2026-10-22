# Commit summary: HealthyData without its mutation token, review fixes

## Scope

The fix of the Claude review of pull request #28 (on `9d38bf8`), on branch `chore/healthydata-token-removed`. The review was done by hand (the code-review skill would have run in another repository) and posted as a pull request review. It found no correctness bug in the code and one weak assertion in a test.

## Changes

- `apps/app-api/test/model-lifecycle.test.ts`, "answers 503 without a client credential: HealthyData refuses the read before the delete": the test checked that every audited call of the fake HealthyData was refused with `401`, which an empty audit also meets. It now also expects at least one call, and that the first is a read, so it shows that HealthyData's `401` is what the app-api reports as `StorageUnavailable`.

No Archi source was ported.

## Validation

- The test file: 7/7.
- `pnpm check` under the machine's smoke lock before this commit.
- No stack run: a test change only; the run against HealthyData `9cf9e21` (`commit-summary-healthydata-token-removed-run.md`) stands.

## Known limitations and follow-up

As in `commit-summary-healthydata-token-removed.md`.
