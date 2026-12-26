# Commit summary: the review fixes of the alerts of the code scan

Refs #569, pull request #577. It builds on `docs/commit-summaries/commit-summary-569-code-scan-alerts.md`.

## Scope

The findings of the agent's own review of pull request #577: six after the refutation, one P2 and five P3, all fixed.

## Findings and what changed

- **The rule named nobody for the alerts that `main` has** (P2): whoever starts an iteration or a batch of issues goes through them first. `docs/testing.md`, the row of the ADR index, and step 1 of the development plan's §8, which is read at that moment, say so.
- **An alert comes back under another number when its line is changed,** if only in its indentation, and not when it moves (P3): corrected in the same two places.
- **A private way to the owner** (P3): the rule names "Report a vulnerability" on the security page of the repository.
- **`README.md` said that the repository is still private** (P3): it is public.
- **A comparable place was left out** (P3): `scripts/lib/healthydata-access.mjs` takes the slashes off the smoke stack's address by the pattern of the two clients now.
- **The time limit of the two new tests stood close to what they guard against** (P3): their address is twice as long.

## Archi

Nothing ported.

## Validation

- `pnpm check`, with `main` at `ba5208db` merged in: passed, with 6,240 unit tests (2 skipped) and 32 performance tests.
- Not run: the smoke suite, which the pull request's CI runs. No Trilibre commit was tested in this round (`main` was `0c7ab0c`).

## Findings not fixed

None.
