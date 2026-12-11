# Commit summary: the review fixes of breaking a word between whole characters (#481)

## Scope

The own review of pull request #492. One reviewer covered every angle and then tried to refute each candidate. One finding held, a P3, fixed here.

## The finding and its fix

- **P3, a known limitation without an issue.** The first summary names the model tree's rendered text, which the app-api cuts at 256 code units and so can split a character. That is still work, so it links an issue now: #493. The summary's line gets the link; the claim itself was right.

Candidates refuted, with their measurements in the review:

- **The cost of segmenting stays linear.** A word is segmented once, not once per piece. A single cluster of 100,000 marks, or a long chain of zero-width joiners, segments in under 1 ms.
- **The changed budget tests still catch #474's regression.** The word-joiner case fails without the bound on code units. Four of #474's tests fail without the stop on letters.
- **Single-unit text wraps as before.** The frozen drawings are unchanged.
- **`Intl.Segmenter` has the same rule in every locale and runs wherever the notation runs.** Only the engine's Unicode version can differ, which the summary already lists.

## Validation

- No code changed, so no check was run for this commit. The check of the first commit stands.
- HealthyData: no stack ran.

## Known limitations

As in the first summary.
