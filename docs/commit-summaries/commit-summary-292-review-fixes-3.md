# Commit summary: the third review fixes of the documents' status and their check (#292)

## Scope

The own review of pull request #342 (issue #292), round 3, at head `9871777`: reviewers per angle (correctness and scope, tests, the documents' truth, the agreements), then a refutation of every finding. 4 findings survived, all low; 0 candidates were refuted. All 4 are fixed in this commit. Of finding 1, the claimed contradiction with the development plan's refinement of iteration 20b was not upheld by the refutation and stays; of finding 3, a fence in a block quote stays unseen.

## Findings

1. **The end-user plan was closed as a record while its workset O5 is open** (low, `docs/end-user-authentication-plan.md`). Held: #123 (O5) is open in the milestone "Authentication and authorisation extensions", and O5 holds more than the rollout: the preview's single sign-on settings in `scripts/stack.mjs`, ADR-0016's sentences on 20b, and the end of iteration 20b in the development plan. The ADR index's row "The status of work in the documents" keeps a dated status line for a plan whose work is still open. The plan's opening is now such a line, of 2026-12-03: iterations 20 and 20c and the worksets O1 to O4 carried out, with their pull requests, issues, and milestone, and O5 open as #123, with what it holds and its milestone; the sections below stay the record. So three plans now have a status line (performance, touch shell, end-user authentication) and one is a record (HealthyData authentication), where `commit-summary-292-status-as-today.md` names two and two. Stays: the development plan's "Refinement (2026-11-12)" of iteration 20b, which names O1 to O5 as #119 to #123 of the milestone. It is a dated record that was true on its day, outside this pull request's diff, and the refutation did not uphold that part.
2. **The touch shell plan called the measurement the last part of T11's list** (low, `docs/touch-shell-plan.md`). Held: in T11's row the documents of section 7 come after the measurement, and the WebKit run, also in that list, is still open (#206). The sentence, new in the second review fixes, now says that T11's first pull request left the measurement open, as it left the WebKit run itself to #206.
3. **The fence rule missed a fence in a list item, and took a line that starts with a code span of three backticks as a fence** (low, `scripts/lib/doc-paths.mjs`). Held, latent: on this tree the check and markdown-it 15.0.3 found the same spans. The code spans are now found outside the lines that `fencedLines` marks as a fenced code block. It follows CommonMark's list items. A fence stands at most three columns right of the text of the list item it is in, or of the line's start outside a list (a tab to the next multiple of four). A non-blank line left of the item's text ends the item and the block in it, but for a lazy line, which goes on with the item's paragraph. An item without text, or with indented code after its marker, has its text one column after the marker. A backtick fence's opening has no backtick after its run, so a line that starts with a code span of three backticks or more opens none. Stays: a fence in a block quote is not seen as one, so a span in it is checked; no document has one. The module's header and `docs/testing.md` say so.
4. **No test covered a closing fence's length or its "nothing after it"** (low, `scripts/lib/doc-paths.test.mjs`). Held: a test now puts a shorter fence of the same character, and a fence with an info string, inside a fence, and white space after a closing fence.

## Changes

- `scripts/lib/doc-paths.mjs`: `FENCE` is replaced by `FENCE_OPENING` (no backtick in a backtick fence's info string) and `FENCE_CLOSING`, with `LIST_MARKER`, `HEADING`, `columnAfter`, and `fencedLines`, which tracks the open list items and the open fenced code block line by line; `codeSpans` skips the lines that `fencedLines` marks. The module's header names the list item and the block quote.
- `scripts/lib/doc-paths.test.mjs`: five tests: a closing fence's length, info string, and trailing white space; a fenced code block in a list item (the form of `docs/testing.md`'s numbered steps, four columns, a tab, a fence after the marker, a lazy line); the end of a list item and of its block (a line left of the item's text, an item without text or with indented code after its marker, a heading, a block quote, a paragraph after a blank line); a line four columns past its container (also by a tab, also as a closing fence); a line that starts with a code span of three or four backticks, and a tilde fence's info string with a backtick.
- `docs/end-user-authentication-plan.md`, `docs/touch-shell-plan.md`, and `docs/testing.md` (the check's rules) as the findings say.

## Tests

Shown to fail without the fix, then restored (the module equal before and after): with the module of `9871777`, 3 of the new tests fail (the list item's block, its end, and the code span of three backticks). Each of 15 one-line changes of the new rules fails at least one test of the 58 in `doc-paths.test.mjs`, `check-docs.test.mjs`, `repository-layout.test.mjs`, and `ci-workflow.test.mjs`: the closing fence's length rule and its "nothing after it" (the two changes of finding 4), a backtick allowed in a backtick fence's info string, no lazy line, no end of a list item, no four-column rule, no end of a block at a line left of its item, a closing fence at any indentation, a heading or a block quote taken as a lazy line, no fence after a marker, a tab as one column, the container always the line's start, and no rule for an item without text or with indented code after its marker.

Every case of the new tests gives the same code spans as markdown-it 15.0.3, and so do the two cases of finding 3. Only a fence in a block quote differs, as stated.

## Validation

- `pnpm check` passed: the generator checks, typecheck, lint, formatting, `pnpm docs:check` (61 Markdown files, two layout lists), the architecture rules, 3426 unit tests with 2 skipped, and the 20 performance tests.
- The targeted tests `pnpm vitest run scripts/lib/doc-paths.test.mjs scripts/lib/check-docs.test.mjs scripts/lib/repository-layout.test.mjs scripts/lib/ci-workflow.test.mjs`: 58 passed.
- Over the 61 checked documents of the tree, the new `codeSpans` finds the same spans as the one of `9871777`, and the same as markdown-it 15.0.3, but for two table cells under `.cache/` that hold an escaped `\|` (not checked).
- The status of #123 (open, label `waiting-for-user`, milestone "Authentication and authorisation extensions") and of #206 (open) was read from GitHub.
- Prettier and ESLint on the changed files; `git diff --check` clean.
- No smoke run, so no HealthyData commit applies: the fixes change documents, the check of the documents, and its tests; no route, stored data, fixture, or runtime contract changes.

## Known limitations and follow-up

- The check sees a span on one line only, no fence in a block quote, no reference-style links and no targets of Markdown links, and no name without a slash. A span in an indented code block is checked as before.
- The rewrite of the development plan is #346, §11 of the agreements is #309, and whether the view of 500 objects gets a settle time of its own is #347, the user's decision.
