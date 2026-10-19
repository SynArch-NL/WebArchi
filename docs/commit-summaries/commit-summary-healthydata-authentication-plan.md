# Commit summary: HealthyData authentication, impact and plan

## Scope

Documentation only, on the new branch `docs/healthydata-auth-impact` from `main` at `8dccc59`, created at the user's request. HealthyData pull request #31 records an ADR and an implementation plan for authentication and authorisation in HealthyData:

- service clients with coarse scopes;
- `x-on-behalf-of`;
- the replacement of `TRIPLE_MUTATION_TOKEN`;
- a runtime database role, a TLS mode, and secrets from `.env`.

This note records what that means for WebArchi, and how the app-api, the installer, the stacks, the tests and the CI keep working.

## Changes

- New `docs/healthydata-authentication-plan.md`:
  - HealthyData's change per phase;
  - a verified map of every HealthyData call of WebArchi, with the scopes it needs;
  - what breaks per phase;
  - six worksets (W1 to W6) with their order relative to HealthyData;
  - five decisions for the user;
  - four findings (D1 to D4) and the risks.

  It is a separate file so that it does not conflict with the development plan of the open iteration 17. The worksets move into the development plan, and the decisions into an ADR-0015, when they are scheduled.
- `docs/todo.md`: a backlog entry pointing to the note.

## Archi sources

None.

## Validation

- Code facts checked with file and line references:
  - the HealthyData client (`apps/app-api/src/healthydata/client.ts`, `packages/healthydata-client`), its callers, and the configuration;
  - the semantic installer (`packages/semantic-install`);
  - the smoke suite, the read smoke, and the storage measurement;
  - the contract check;
  - the compose files, `scripts/stack.mjs`, `scripts/lib/healthydata.mjs`, the CI workflow, and the web proxies.
- HealthyData was read only: `main` at `a7c0f3a`, and the ADR branch `docs/auth-adr-and-implementation-plan` at `6098e25`. Nothing in HealthyData was changed.
- `git diff --check` is clean. Markdown is formatted by hand (`.prettierignore`).
- Not run: `pnpm check`, the smoke and GUI suites, and a stack. No code changed, and the smoke tests are not affected.

## Limitations and follow-up

- HealthyData's ADR is `proposed`. If HealthyData changes the phasing or the scope names, this note is updated.
- Decisions 6.1 to 6.5 are the user's. W1 to W3 must be on `main` before HealthyData merges phase 1.
- No comment was placed on HealthyData's pull request about this consumer dependency. That needs the user's approval.
