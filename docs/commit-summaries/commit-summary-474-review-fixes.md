# Commit summary: the review fixes of wrapping a long word (#474)

## Scope

The own review of pull request #480 (issue #474), at the full depth: reviewers for correctness, security, tests, and documentation, then a refutation of every candidate. Two findings held, both P3; four candidates were refuted (edge cases of the search, the budget tests, the reference comparison, and the canvas cache). Both findings are fixed here.

## Changes

- **correctness-1, the widths of a joining script are not monotone:** in a canvas, Arabic `ل` measures wider than `لا` (a ligature) and `ث` wider than `ثع` (a joining form), so the doubling and halving search could stop at a piece shorter than the old loop's, or at none, where a longer one fits; in a browser's canvas 18 of 575 Arabic cases differed. `wrapText` (`packages/notation/src/text.ts`) now finds each piece with `longestFittingPiece`: the search gives a piece that fits whose next one does not, and then the pieces with fewer than `WIDENING_LETTERS` (3) letters beyond that next one are tried, longest first, as the old loop tried them. Marks and format characters, such as a zero-width non-joiner, do not count as letters. Where a text measures wider than each of its beginnings three letters shorter, that is exactly the old loop's answer, since no longer piece can fit; the search alone gave it only where widths never shrink. For a Latin word it costs two more measurements a piece. (Corrected by the second review fixes, `commit-summary-474-review-fixes-2.md`: this said that the work stays linear in the word's length, which did not hold for a run of marks or format characters, which counts no letters, so the window reached the word's end; the window is now bounded in code units too.)
  - Why three letters: in Chromium's canvas, over Arabic, Persian, Urdu, Syriac, Mongolian, N'Ko, Hebrew, Devanagari, Bengali, Thai, and Latin words in four fonts, a text narrowed over at most one letter, and over two once (a Persian word with a zero-width non-joiner, bold at 16 pixels). Comparing the old loop with this one on those words at widths of 3 to 149 pixels gave 0 differences in 13,524 cases; with a window of two letters, 5 differed.
  - The doc comments of `wrapText` and `longestFitting` no longer state that widths only grow; `longestFittingPiece` and `WIDENING_LETTERS` say what is assumed and why.
- **`packages/notation/test/text.test.ts`:** a measure `JOINING` that mimics a joining script (`L` 9 wide, `LA` 7; `T` 11, `TE` 9; `Y` 12, `YE` 7, `YEE` 11, narrower over two letters). A new test breaks words where a piece fits only past one that does not, against fixed lines and the old algorithm; the comparison with the old algorithm also runs every sample in those letters with that measure; and a word of 10,500 joining letters wraps within a budget of work (two measurements and 20 measured characters per character). The box too narrow for one character now costs three measurements per character (the character and the two longer pieces), so its budget of calls is 40,000 for 10,000 characters instead of 20,000; its budget of measured characters stays 200,000, which the old algorithm exceeds at once.
- **docs-rules-1:** the known limitation of `commit-summary-474-wrap-long-word.md`, a break inside a character outside the Basic Multilingual Plane, now links #481.
- **`commit-summary-474-wrap-long-word.md`:** its statement that a canvas's widths only grow as characters are added was wrong; it now says where the result is the same and points here, marked as corrected.

## Validation

- Mutations: with the head before these fixes, the new joining test and the extended comparison fail (2 tests); with a window of two letters instead of three, the same 2 fail; with the `wrapText` of `main`, the four budget tests fail, the joining one among them.
- Measured work at a line of 100 pixels: 100,000 characters cost 66,666 calls and 1,127,691 measured characters for 5,556 lines (55,556 and 899,936 before these fixes); 10,000 characters cost 6,666 calls and 112,691 characters; the box too narrow for a character costs 29,997 calls for 10,000 characters.
- The notation's tests passed (309), the frozen drawings among them, unchanged.
- The full check: see the pull request.
- No smoke run in a review round; the smoke suite runs in the pull request's CI. HealthyData `main` at the time: 7befee5.

## Known limitations

- The window assumes that a text measures wider than each of its beginnings three letters shorter. A font that narrows a text over more letters could still give a shorter piece than the old loop; every piece still fits, but a single character wider than the line, as before.
- A break still splits a character outside the Basic Multilingual Plane or a combined letter (#481).
