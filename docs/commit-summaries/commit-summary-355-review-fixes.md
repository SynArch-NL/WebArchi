# Commit summary: the review fixes of the line breaks in documentation (#355)

## Scope

The review of pull request #698 (correctness, security, tests, and documentation, by one reviewer) left two findings, both fixed here.

## Changes

- **A break in a `pre` within a line showed as two** (P2). markdown-it's option `breaks` writes a line end behind the `br`, which a browser shows inside a `pre`. A `pre` that does not begin its line is part of a paragraph for Markdown, so its breaks are of this kind. `apps/web/src/markdown.ts` now writes the `br` alone, as Archi does. The test has such a `pre`, and the texts of Archi's own test give the HTML that Archi gives.
- **The first commit summary said that every export writes the text as it is stored** (P3). The CSV export does not. The sentence is corrected there.

## Archi

`MarkdownConverter` (`softbreak("<br/>")`), as in the first commit.

## Validation

- `pnpm check`: 10,030 tests passed (4 skipped), and the 32 of the performance suite.
- Not run here: the smoke suite and the GUI flows, which run in the pull request's CI.

## Known limitations

None.
