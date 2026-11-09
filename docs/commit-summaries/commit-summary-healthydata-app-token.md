# Commit summary: HealthyData is checked out with a token per run

## Scope

An environment change: the CI no longer uses a long-lived token to check out HealthyData.

## Changes

- `.github/workflows/ci.yml`, job `integration-smoke`: the job creates a token per run from the secrets `HD_READ_APP_ID` and `HD_READ_APP_KEY`, with read access to HealthyData only, and checks HealthyData out with it. The check for missing credentials names those secrets.
- `docs/testing.md`, `docs/development-agreements.md`: the new secrets.

## Validation

- `vitest run scripts/lib/ci-workflow.test.mjs`. The checkout runs in this pull request's own smoke job, against HealthyData `155f22c`, its `main` at that run.
- Not run locally: the smoke stack and the GUI tests, as this change only affects the CI.
- Independent review, then an attempt to refute each finding. Outcome: the token is created after the wait for the lock, and this section is complete.

## Known limitations and follow-up

- `app-id` is deprecated in favour of a client id in this action, and still works; the secret holds the numeric id.
- The old secret is removed after this change has merged.
