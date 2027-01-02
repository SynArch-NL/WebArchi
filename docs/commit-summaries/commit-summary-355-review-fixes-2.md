# Commit summary: the full review of the line breaks in documentation, and its fix (#355)

## Scope

The first review of pull request #698 was done by one reviewer for every angle, without anyone who tried to refute the findings. This repository asks for more of a change to code, so the whole change was reviewed again at its last commit: three reviewers with one angle each (correctness; security and tests; documentation and the rules of this repository), and then a separate reviewer who tried to refute each finding. Correctness and documentation had no findings. Security and tests had one, which held, and it is fixed here. The external reviewer's remark on a comment is handled too.

## Changes

- **A line break inside an SVG or MathML made what follows in it show as text** (P2). A browser's parser ends both at a `br`, so the styles and the texts of a drawing that stands within a paragraph showed in the preview, where ADR-0022 says that they go with the SVG. Nothing of it ran, and nothing outside the list of ADR-0022 reached the page. In a `textarea` the `br` itself showed as text, and in a `select` two words could become one. `apps/web/src/markdown.ts` leaves a break inside these four a line end. ADR-0022 names it for SVG and MathML.
- **`apps/web/test/markdown.test.ts`** has a line break inside each of the four, behind them, in an SVG that ends itself, and behind an end without its beginning.
- **`apps/web/test/markdown.performance.ts`:** the comment names the time that the first input takes with markdown-it 15.0.2, now that its lines are a code span: 29 s.

## Archi

Archi's `MarkdownConverter` writes its `<br/>` inside an SVG too. The difference follows from ADR-0022, by which the preview shows nothing of an SVG.

## Validation

- The new test fails without the fix. `pnpm check`: 10,031 tests passed (4 skipped), and the 32 of the performance suite.
- Not run here: the smoke suite and the GUI flows, which run in the pull request's CI.

## Known limitations

An empty line, two spaces at the end of a line, or emphasis inside an SVG within a paragraph still end it, as before this issue.
