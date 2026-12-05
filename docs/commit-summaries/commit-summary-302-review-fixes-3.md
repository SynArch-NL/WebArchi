# Commit summary: the third review's fixes of the rendered documentation (#302)

## Scope

The agent's third review of pull request #350, of the commit of the second round's fixes (`37fafc4`), which changed the sanitiser in four places: the cells that a cell spans are held to 1 to 12, a link holds only text and formatting, an `a` that is no link becomes a `span`, and a link whose text shows nothing shows its address. A light, focused review, as the pull request had two full ones: one reviewer read that commit, ran the head's renderer in headless Chromium, and tried to refute its own candidates. Four of six were refuted (a link kept that holds a block or a link in the page that the browser reads, or that is empty after its content is re-parented: 125 structural texts read twice by the page found none; a legitimate link lost; the `span` carrying an attribute of the `a`; a statement of the Consequences on a link around a heading), and two findings held.

## The findings and what changed

1. **(P2) The worst table that the bound of twelve allows is about fifteen times slower than ADR-0022 said.** A first row of cells that each span 12 columns, with rows of one cell below it, takes 0.7 s for 20 kB of text and 4.3 s for 50 kB, and at 100 kB the page ends, where the ADR gave 0.05 s, 0.3 s, and 1 s for another shape. A table of that shape without any span takes 0.2 s, 1.4 s, and 5.8 s, so the cost is that of a table's length and no lower bound on a span takes it away: the code needs no change. **Changed, the record:** choice 1 of ADR-0022 says what the bound does (a short text can no longer hold the page by its spans) and what it does not (a long table stays dear), with the review's measurements and the earlier ones named as of a shape that was not the worst; the comment on `SPAN` in `apps/web/src/markdown.ts` no longer says that the page is not held; and issue #354, the bound on a text's length, has the tables' measurements in a comment, as its own were of removed tags only.
2. **(P3) A link whose text is only a mark of an interlinear annotation (U+FFF9 to U+FFFB) kept that text and showed nothing** where the font has an empty glyph for it: 0 px wide and still a stop for the keyboard. **Changed:** the three characters are among those that show nothing, so such a link shows its address; three cases in the test of those characters, which fail without the change. ADR-0022 and the comment say that no list of such characters is complete for every font, and that these are the ones a measurement of every character in a browser found. A class of all format characters was not taken: it holds characters that do draw, such as the Arabic number signs.

No Archi source is involved.

## Validation

- `apps/web/test/markdown.test.ts`: 91 tests passed (88 before); with the three characters taken out of the class again, the three new cases fail.
- `pnpm check`: passed, 3602 unit tests with 2 skipped and the 20 performance tests.
- Not run again: the smoke suite, which passed on `37fafc4` (158 of 158 steps and the GUI flows `properties` and `touch-shell-model` with HealthyData `main` `f6071c6`); this commit changes one class of characters in the sanitiser, a comment, a test, and the ADR, and no GUI flow previews documentation.
- The measurements of finding 1 are the review's, taken in headless Chromium on one machine, each table in a fresh page; they were not repeated for this commit. Firefox and WebKit were not measured.

## Known limitations and follow-up

- A long table, a long run of tags that are not listed, and an image that shows as its description alone cost time that grows faster than the text: issue #354.
- A single line break shows as a space where Archi shows a new line: issue #355.
