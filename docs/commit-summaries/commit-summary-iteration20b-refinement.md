# Commit summary: iteration 20b refined into issues

## Scope

Issue #99, on the branch `docs/99-iteration-20b-refinement` from `main` at `65c9ef3`: the refinement of iteration 20b, single sign-on, after the user's decisions of 2026-11-12 (the provider Microsoft Entra ID, the local login kept, an unknown identity refused until an admin links it, the levels WebArchi's). Documentation and issues; no code.

## Changes

- **`docs/end-user-authentication-plan.md`, section 10:** the requirements, what exists, the design added to section 2.9 (Entra ID's registration and the identity's key, the discovery address apart from the issuer, the kept attempts for the admin to link from, the web, sign-out, the mock provider in the repository and in the smoke stack with its cross-site callback, the preview's credentials file), decisions 10.1 to 10.12, worksets O1 to O5 with their issues, and the risks.
- **`docs/development-plan.md`, iteration 20b:** the refinement paragraph, as iteration 20c has one.
- **`docs/adr/README.md`:** the row of decisions 10.1 to 10.12 in the table of other decisions; ADR-0016 already records single sign-on's design (section 2.9, decision 5.20) and gets its "built" sentences with workset O5.
- **Issues #119 to #123** in the milestone "Iteration 20b", one per workset, each the size of one pull request, each depending on the one before it.

## Archi sources

None; Archi has no users.

## Validation

- `pnpm format:check` on the changed files passes. Documentation only.

## Limitations and follow-up

- The worksets build on the user's app registration in the tenant only at O5; O1 to O4 run against the mock provider.
