# Commit summary: the review fixes of the refinement of iteration 20b

## Scope

The own review of pull request #124 (issue #99), the lighter form, posted on the pull request with four inline findings. All four are fixed in this commit; none is left.

## Changes

- **The provisioned address** (`docs/end-user-authentication-plan.md`, section 10.3): under `user` and `disabled` the address comes from the `email` claim, or `preferred_username` when that is an address, and is verified only when the token says `email_verified`; an address already in use refuses the provisioning and keeps the attempt for an admin, so that nothing links by e-mail.
- **The admin's link to an admin account:** allowed as the admin's deliberate act; "never to an admin" binds the automatic paths, which never link and never create an admin.
- **Decision 10.12:** one pull request per workset dates from the move to issues (2026-11-09); iteration 20 shipped in three.
- **The mock provider's port:** `127.0.0.1:3012` in the design, decision 10.10, and the risk table; issue #121 names it too.

## Archi sources

None.

## Validation

- `pnpm format:check` on the changed files passes. Documentation only.

## Limitations and follow-up

- None.
