# Commit summary: the full review of the touch shell that matches, reads, and reports as the classic one (#307)

## Scope

The first review of pull request #706 was done by one reviewer for every angle, without anyone who tried to refute the findings. This repository asks for more of a change to code, so the whole change was reviewed again at its last commit: three reviewers with one angle each (correctness; security and tests; documentation and the rules of this repository), and then a separate reviewer who tried to refute each finding. Correctness and security had no findings. Documentation had three and the tests two (all P3), and all five held and are fixed here. No behaviour changes.

## Changes

- **ADR-0020** said that the app-api's contracts do not change for the touch shell. This change adds `viewpoint` to `createView`, and an earlier one the `offset` of the search. The ADR says now that none was planned, and that an issue that needs one follows data-first, with the decisions of the touch plan that did.
- **`docs/performance-plan.md` (C3)** left out that a selected connection reads the relations of its two ends, in both shells, for its reconnect. That is meant and stays. The text of the pull request names it too.
- **ADR-0016** marks as the agent's choice that the relations and the views of a concept hold the sheet only while they are in sight: it stands within a decision of the owner that did not say so.
- **`apps/web/test/validator.test.tsx`:** a second change of the same kind counts as a change since the validation too. The test passed when only the kinds were compared.
- **`apps/web/test/touchViews.test.tsx`:** a sketch is made without the viewpoint that was chosen for an ArchiMate view before, which the app-api would refuse. No test held it.

## Archi

Nothing ported.

## Validation

- Each of the two tests fails when the code is changed as its line above says. `pnpm check`: 10,042 tests passed (4 skipped), and the 32 of the performance suite. One failed: the count of round trips that #710 is about, which depends on the clock of a busy machine; its file passed when it ran alone.
- Not run here: the smoke suite and the GUI flows, which run in the pull request's CI. So no Trilibre commit was used.

## Known limitations

None beyond those of the first summary.
