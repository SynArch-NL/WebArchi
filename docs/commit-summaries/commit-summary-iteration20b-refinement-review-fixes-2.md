# Commit summary: the external review's findings on the refinement of iteration 20b

## Scope

The external review of pull request #124 (issue #99) had two findings, both P2; both are fixed in this commit, none is refuted.

## Changes

- **An admin's link to an admin account, reconciled with ADR-0016:** decision 10.13 records that such a link is allowed as the admin's deliberate act and narrows the "never to an admin" of decision 5.20, section 2.9, and ADR-0016 to the automatic paths, which never link an identity to an existing user and never create an admin; the first admins are the users who asked for single sign-on. Section 2.9 and ADR-0016 carry the dated narrowing; the index row names 10.13.
- **Rediscovery made explicit:** `openid-client` refreshes the keys on an unknown key ID but keeps the discovery document as fetched, so the design and the risk table say that the app-api fetches the document again itself and rebuilds the configuration after a failed token exchange or verification, once per minute at most (workset O2; issue #120 says so).

## Archi sources

None.

## Validation

- `pnpm format:check` on the changed files passes. Documentation only.

## Limitations and follow-up

- None.
