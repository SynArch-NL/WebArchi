# Commit summary: the second review fixes of wrapping a long word (#474)

## Scope

The second own review of pull request #480 (issue #474), after the first review fixes. Two findings held after the refutation, a P1 and a P3; both are fixed here.

## Changes

- **review2-1 (P1), a run of marks or format characters made the window unbounded:** `longestFittingPiece` (`packages/notation/src/text.ts`) skipped every combining mark and format character without a limit when it widened the window past the first count that does not fit, and then tried every count of that window, longest first. A word of only marks (U+0301) or zero-width non-joiners holds no letter, so the window reached the word's end for every piece, and the work was cubic again: 10,000 U+0301 at a line of 100 cost 496,296 measurements of 1,691,583,858 characters with a fixed-width measure, and 4,000 cost 5.4 s with the estimate. The window now also ends `WIDENING_UNITS` (16) code units past that count, however few letters they hold, so a piece costs at most 16 more measurements, and a Latin word still two more. Two letters with a few marks each, the most over which a text of a joining script was seen to narrow, take less than half of it.
- **review2-2 (P3), letters were counted by UTF-16 code unit:** a letter outside the Basic Multilingual Plane counted as two, so a joining script there (Adlam, Hanifi Rohingya, Sogdian) got a window of one letter. Letters are now counted by code point; a low surrogate at the window's start, the second half of a character that the count before began, counts no letter.
- **Doc comments:** `wrapText` and `longestFittingPiece` say that the window is bounded in code units too, and that the work stays linear also for a word of marks or format characters.
- **`packages/notation/test/text.test.ts`:** words of 10,000 combining marks, of 10,000 zero-width non-joiners, and of 200 letters with 50 combining marks each wrap within a budget of two measurements and 40 measured characters per character, with a fixed-width measure and with the estimate; a joining word with a zero-width non-joiner that measures nothing keeps the old loop's pieces, which tests that a format character counts no letter (nothing tested that before); and the joining measure's `YEE` in two Adlam letters gives the old loop's pieces.
- **The earlier summaries:** `commit-summary-474-review-fixes.md` said that the window costs two more measurements a piece, so the work stays linear; that did not hold for these words, and it is corrected there, marked as such. `commit-summary-474-wrap-long-word.md` now says that the window is bounded.

## Validation

- Mutations: with the `text.ts` of the head before these fixes, the four new budget and astral tests fail (the budget ones over budget at once); without the bound in code units, the three budget tests fail; counting by code unit again, the Adlam test fails; counting a format character as a letter, the non-joiner test fails.
- Measured work at a line of 100: 10,000 U+0301 or zero-width non-joiners cost 2,979 measurements of 269,805 characters with a fixed-width measure, and 17,127 of 329,554 with the estimate (pieces of some 14 characters); 10,000 `x` cost 1,593 and 7,494 measurements, unchanged.
- The notation's text tests passed (30), the comparison with the old loop in plain and joining letters among them.
- The full check: see the pull request.
- No smoke run in a review round; the smoke suite runs in the pull request's CI. HealthyData `main` at the time: 7befee5.

## Known limitations

- A text of a joining script that narrows over more than 16 code units past the first count that does not fit, or over more than two letters, could still give a shorter piece than the old loop; every piece still fits.
- A break still splits a character outside the Basic Multilingual Plane or a combined letter (#481).
