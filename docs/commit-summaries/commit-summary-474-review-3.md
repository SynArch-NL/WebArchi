# Commit summary: the third own review of wrapping a long word (#474)

## Scope

The own review of the second fix commit of pull request #480, `65f6530`. The commit changes behaviour, so it was reviewed again before the pull request is marked ready. The coordinator read the diff of `packages/notation/src/text.ts` and its tests. This summary records the review; it changes no code.

## Review and outcome

No finding.

- **The window is bounded.** `WIDENING_UNITS` limits it to 16 code units past the first count that does not fit, so the descending tries cost at most 16 measurements a piece. The budget tests hold this for 10,000 combining marks, 10,000 zero-width non-joiners, and a mark-heavy word, with both measures.
- **Letters are counted by code point.** A low surrogate at the window's start counts as no letter, and the Adlam test holds it.
- **The cap can end the window inside a surrogate pair.** A try there measures half a character. Such a piece is kept only if it fits, which is the code-unit breaking that #481 covers. It is not new.

## Validation

- The fix agent's full check at `65f6530` passed.
- HealthyData: no stack ran in this review. `main` was `7befee5`.

## Known limitations

None new.
