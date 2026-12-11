# Commit summary: the label's text of documentation bounds the Markdown tables it renders (#475)

## Scope

Issue #475, found by the work on #354 (pull request #468): the app-api writes a model object's documentation as plain text for `${documentation}` in a label expression (`markdownText`), and markdown-it fills each row of a Markdown table up to the columns of its head there, as it did in the web's preview before #354. 100 kB of tables with rows of one cell under a head of 256 columns took 9.7 s, on the thread that answers every other request, and 200 kB ran the app-api out of memory. This change gives the app-api the web's bound of 10,000 empty cells at the ends of the rows of one text's tables (ADR-0022, choice 10), applied while markdown-it parses, so that the cells beyond it are never made. The decision is recorded in ADR-0022, choice 10.

## Changes

- `apps/app-api/src/models/markdown-table.ts` (new): markdown-it's block rule of tables, ported to TypeScript, with one change: a body row keeps the empty cells at its end only while the text has some of the 10,000 left (`EMPTY_END_CELLS`), and a row whose cells are all empty keeps its first, as the web's rule after the block rules does. The cells beyond the bound are never made. `boundTables` puts it in place of markdown-it's rule, with the rules that a table interrupts (a paragraph, a reference), which `Ruler.at` would forget otherwise. The bound is counted per parse, by its environment.
- `apps/app-api/src/models/markdown-text.ts`: its parser uses `boundTables`.
- `THIRD_PARTY_NOTICES.md`: a section for markdown-it (MIT), with the ported rule and its licence notice.
- `docs/adr/0022-rendered-documentation.md`: choice 10 says that the app-api's text of documentation has the same bound, with its measurements and the options not chosen; the Consequences name the port.

The comparable places were checked: the app-api renders Markdown only in `markdownText`, which every server-side label goes through: the labels of a view's read, which the label preview and the image of a view use too, and the labels of folders in the model tree. The exports write documentation as it is stored and render no Markdown; the web renders label expressions only through the app-api, and its preview of documentation has its own bound since #354.

No Archi source is ported; the ported code is markdown-it's (src/rules_block/table.ts of markdown-it 15.0.3, MIT). Deviation from Archi, with its reason: Archi's text of a row writes a delimiter for every cell up to the head's columns; beyond the first 10,000 empty cells at the ends of rows of one text, WebArchi's row ends with its last cell that holds text, as the web shows it, because those cells cost the server time and memory for every read of a view that shows the label.

### Choices

- **Chosen:** the web's bound of 10,000 empty end cells per text, with the same rows, so that the label shows what the web's preview shows of the same tables. **Not chosen:** a bound on the text, the first 10,000 characters as the preview: a label shows the text whole in Archi, and 10,000 characters of such tables still took 0.8 s per label.
- **Chosen:** a port of markdown-it's rule of tables that never makes the cells beyond the bound. **Not chosen:** the web's rule after the block rules, which still makes every cell first (2.9 s for 100 kB, and the memory of 200 kB); wrapping markdown-it's rule and dropping cells as it pushes them, which relies on the order in which the rule makes its tokens, stated by no interface of markdown-it.

## Validation

- `apps/app-api/test/markdown-table.test.ts` (new): the port makes markdown-it's own tokens with the web's bound applied after the block rules, on 21 tables of every shape that the rule tells apart (alignments, escaped bars, an interrupted paragraph and reference, a table in a list and a quote, what ends a table, too few delimiters, indented code, markdown-it's own bound per table), and markdown-it's tokens unchanged on the cases of Archi's conversion; the cells of rows beyond the bound over two tables; the first cell of a row whose cells are all empty, and the bound counted per text; and the text written of the cells kept. Mutations: keeping every cell (`return columnCount`) fails five tests; dropping the first cell of an empty row fails one; `Ruler.at` without the interrupted rules fails one.
- `apps/app-api/test/markdown-text.performance.ts`: a new case writes 100 kB of such tables and counts the tokens that the block state makes, not the time (#460): at most three per character of the text and per cell of the bound (146,000 of at most 334,000), and the text written within twice the bound's cells beyond the source's length. Without `boundTables` it fails with 11,125,464 tokens.
- `apps/app-api/test/reader.test.ts`: the read of a view whose label shows 100 kB of such tables makes the HealthyData calls of one with a short text, within ADR-0011's bound, and gives `markdownText`'s text. That read took 0.27 to 0.30 s against the in-memory HealthyData of the unit tests (9.7 s for the text alone before).
- Measured on a machine that other work loaded: `markdownText` of such tables took 0.13 s for 10 kB, 0.3 s for 100 kB, 0.45 s for 200 kB, and 1.9 s for a megabyte.
- `pnpm check`: passed, 5,613 unit tests with 2 skipped, and 32 performance tests.
- Smoke run on a fresh smoke stack with HealthyData `main` `7befee5`: 169 of 169 integration steps, and the GUI flow `formatting.spec.ts` (9 tests), which edits label expressions, passed. No smoke step draws a label of documentation with such tables; the bound is covered by the unit and performance tests above.

## Known limitations and follow-up

- The port has to follow markdown-it's rule of tables. `markdown-table.test.ts` compares the tokens of the two on fixed inputs only, so a dependency update of markdown-it that changes the rule's cost or its tokens on other inputs would pass it; the review fixes (`commit-summary-475-review-fixes.md`) add a test that pins the hash of the installed rule's source, so that such an update fails and the port is then brought up to date with it. (Corrected in the review fixes: this statement said that the comparison of tokens alone catches every change of the rule.)
- The text of documentation still has no bound on its length; its cost grows with the length for every shape found, as with the inputs of markdown-it's advisories.
