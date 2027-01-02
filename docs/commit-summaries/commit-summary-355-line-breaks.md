# Commit summary: a single line break in documentation shows as a new line, as in Archi (#355)

Closes #355.

## Scope

The preview of documentation and of a model's purpose showed a single line break as a space, as plain Markdown has it. Archi writes a new line for each. A text written in Archi with one line per item read as one paragraph in WebArchi. The owner chose Archi's way.

## Changes

- `apps/web/src/markdown.ts`: a single break is written as a `br` alone. markdown-it's option `breaks` writes a line end behind it, which in a `pre` within a line shows as a second new line. Both shells render through this module.
- ADR-0022: the new line is in the decision, with what was not chosen, and the deviation leaves the consequences. Its row in `docs/adr/README.md` names it.

The other place that renders documentation is the app-api's text for the label expression `${documentation}` (`apps/app-api/src/models/markdown-text.ts`): it writes a line for a single break already, as Archi's `toText` does. The exports to Archi's file and to the exchange format write the text as it is stored. The CSV export replaces tabs, and line breaks when its option asks for it, as Archi's does. Neither renders the Markdown.

## Archi

`MarkdownConverter` of `com.archimatetool.markdown` (`softbreak("<br/>")`), and its test `MarkdownConverterTests.toHtml_Softbreak`, whose texts the new test uses. No code is ported.

## Tests

- `apps/web/test/markdown.test.ts`: a single break is a `br`, two make a paragraph, also with the line ends of Windows, and within a list, a quotation, emphasis, and a link. A break between the rows of a table, the items of a list, or headings, in code, or in a block of HTML makes none. A `pre` within a line shows one new line per break. The first test fails without the change, and with the option `breaks`.
- `apps/web/test/markdown.performance.ts`: the input of markdown-it's advisory about an unclosed title has its 200,000 lines in a code span now. As plain text, each of them makes a line break, and the test would time the sanitising of those instead of the parser: 2.1 to 2.6 s, where the bound is 2 s. The input still takes markdown-it 15.0.2, the version before the advisory's fix, 29 s, and 15.0.3 0.3 s.

The preview renders the first 10,000 characters of a text, so at most 10,000 line breaks. Headless Chromium lays out 5,000 lines of one character in 19 ms.

## Validation

- `pnpm check`: 10,030 tests passed (4 skipped), and the 32 of the performance suite.
- Not run here: the smoke suite and the GUI flows, which run in the pull request's CI. None of them previews a text with a single line break. So no Trilibre commit was used.

## Known limitations

None.
