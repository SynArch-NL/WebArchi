# Commit summary: the review fixes of waiting for TypeScript 7.1

Refs #140. The own review of pull request #164 at its first commit was the lighter form for a documentation change with a decision. It checked the claims against the code and the trial, and each finding was then checked by an attempt to refute it. Six findings survived; all are fixed here.

## Fixed

- **The fix of TS1516 was shown with the characters themselves.** `commit-summary-typescript-7-waits.md` named the escapes as U+D7FF, U+E000, and U+FFFD written out, the form that fails. It now writes them as the ASCII escapes `\uD7FF`, `\uE000`, and `\uFFFD`.
- **The quoted class left out U+E000.** It is now quoted with escapes, as it is in the source, U+E000 included, and says that the source has the characters themselves.
- **"6.0 is current"** contradicted "npm's latest is 7.0.2". The sentence now says that the repository stays a major behind on purpose.
- **"at the latest with TypeScript 7.1"** read as a promise. `docs/technology-choices.md` and the summary now say that support is expected with 7.1.
- **The decision row repeated the assessment.** The row in `docs/adr/README.md` now states the decision and its trigger, and links the summary for the rest.
- **The stack summary of `docs/technology-choices.md`** said "TypeScript (strict, ESM)". It now names 6.0 and refers to the settings.

## Archi

Nothing ported.

## Validation

Documentation only: `pnpm format:check` and `git diff --check`; the escapes checked as ASCII in the file.
