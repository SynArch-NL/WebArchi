# Commit summary: the second review fix of no write to a deleted user (#385)

## Scope

The second own review of pull request #411 (issue #385), "Claude review", round 2: a review of the first round's fixes (`b9be254`) from every angle, with probes and mutations; the coordinator weighed its one candidate. One finding (P3) holds and is fixed here; nothing is refuted.

## Fix

- **ADR-0016 promised `401 InvalidCode` for every sign-in by code of a user deleted meanwhile.** That holds only for the sign-in that verifies the address, the one that writes (`markEmailVerified`) and so meets the deletion in the store. A sign-in by code to an address verified already writes nothing; a deletion between its read of the user and its answer is not met there, and it may answer a session (a probe showed `200` with a new cookie), which the next request refuses with `401`, as for any deleted user: no access is gained. The race is older than this pull request; the sentence was new. The bullet now says which sign-in answers `401 InvalidCode` and what the other one does. The commit summary of the first round already limited the case correctly.

## Not fixed

Nothing.

## Validation

- The formatter and `pnpm docs:check` on the changed documents.
- Text only: no tests, smoke run, or HealthyData commit for this workset; the first round's runs stand (`commit-summary-385-review-fixes.md`, HealthyData `main` at `f6071c6`).

## Known limitations and follow-up

As in the earlier summaries of #385.
