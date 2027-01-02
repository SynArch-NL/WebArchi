# Commit summary: the review of the count of round trips (#710)

## Scope

The review of pull request #711: three reviewers with one angle each (correctness; security and tests; documentation and the rules of this repository), who got the diff and not the author's conclusions. None of them had a finding, so there was nothing to refute and nothing to fix.

They looked at the new counting, at the other tests of the app-api that use a latency (none of them counts round trips by the clock), and at the margin: the file passes with 1, 3, 6, 12, 25, and 50 quiet turns of the event loop on a machine under load. The expected counts are unchanged.

## Validation

- `pnpm docs:check` and the formatting of this file. Nothing else changed, so the checks of the first commit stand (`commit-summary-710-round-trips-without-a-clock.md`).
- Not run here: the smoke suite and the GUI flows, as nothing that they use changes. CI runs them.
