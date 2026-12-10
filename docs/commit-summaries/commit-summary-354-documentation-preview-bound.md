# Commit summary: the preview of a long documentation text stays responsive (#354)

## Scope

Issue #354, a finding of the review of pull request #350 (#302): a documentation text has no bound of its own, and rendering its Markdown preview costs time in the browser of whoever opens it that grows faster than the text for some texts. The issue allowed a bound on the text in the operations and the imports, or a bound on what the preview renders that the preview names; this change takes the second, with a bound on the cells that markdown-it adds to the Markdown tables of one text, which a measurement for the bound found. The decision is recorded in ADR-0022 (Decision, choice 1, new choice 10, Consequences).

## Changes

- `apps/web/src/model/markdownPreview.ts`: `PREVIEW_LENGTH` (10,000 UTF-16 code units) and `previewedText`, the start of a text without half of a surrogate pair; `markdownQuery` renders that start only, and keys its cache by it.
- `apps/web/src/model/PreviewCut.tsx` (new): below the preview of a longer text, "The preview shows the first 10,000 of the N characters of the text; Text shows all of them." Nothing for a text that the preview renders whole.
- `apps/web/src/workbench/properties/sections.tsx` (`Documentation`, classic shell) and `apps/web/src/touch/ObjectFields.tsx` (`TextArea`, touch shell): the preview's element holds the rendered HTML in an inner `div` and the note after it. The text mode still shows and edits the whole text.
- `apps/web/src/markdown.ts`: a rule of markdown-it after its block parsing keeps at most 10,000 empty cells at the end of the rows of a text's Markdown tables. markdown-it fills every row up to the columns of the head, up to 65,536 cells per table and with no bound per text, so 10 kB of tables of 256 columns with rows of one cell held a browser for 3.8 s. Beyond the bound a row ends at its last cell that holds text; no text is lost and no cell moves. The comment on `SPAN` names the bound that now holds a table's length.
- `packages/texts/src/en.ts`: `properties.previewCut`.
- `docs/adr/0022-rendered-documentation.md`: the Decision names both bounds; choice 10 gives the measurements, the other texts of a model, and the options not chosen; choice 1 and the Consequences no longer say that the length has no bound.

No Archi source is ported. Deviation from Archi, with its reason: Archi's documentation preview renders a text of any length; WebArchi's renders its first 10,000 characters and says so, because the preview is part of the page that the reader works in (ADR-0022, choice 10). A Markdown table beyond the bound shows short rows without the borders of their empty cells, where Archi's renderer fills them.

### Choices

- **Chosen:** the bound on what the preview renders, as it protects every reader from every stored text, also one stored before, imported, or written by another client of HealthyData, and loses nothing of the text. **Not chosen:** a `maxLength` in the operations contract with the imports refusing or cutting a longer text: Archi and its files hold texts of any length, which an import or a round trip would lose, and it protects no reader from a text already stored.
- **Chosen:** 10,000 characters, from the measurements in ADR-0022 (the slowest shape, Markdown tables that markdown-it fills up, took 0.5 to 0.9 s with the cell bound on a loaded machine). **Not chosen:** 20,000 (that shape 1.0 to 1.6 s) or 50,000 (the table with spans alone 1.2 s).
- **Chosen:** a bound of 10,000 empty cells at the end of the rows per text, applied to markdown-it's tokens. **Not chosen:** stopping markdown-it's filling itself once the bound is spent, which would also save its parse time, as that needs markdown-it's internal list of rules; dropping empty cells anywhere in a row, which would move the cells after them.
- **Chosen:** no bound on the other texts of a model (names, property keys and values, note texts, label results): the web never renders them as Markdown or HTML. **Not chosen:** bounding them in the contract, for the reasons above.

## Validation

- `apps/web/test/documentationPreview.test.tsx`: four new tests: the start of a text up to the bound, without half of a surrogate pair; the note and the cut preview in both shells, with the whole text in the text mode; no note at exactly the bound. With `previewedText` returning the whole text, three of them fail.
- `apps/web/test/markdown.test.ts`: a new test of the cell bound over two tables, with a cell that is empty in the text kept in its column; it fails with the bound set to `Infinity`.
- `apps/web/test/markdown.performance.ts`: seven new cases render the preview of a text of about a megabyte of one shape each (tags that are not listed, unknown tags, images that are no web address, images inside links, `a` that are no link, a table with spans, Markdown tables that markdown-it fills up) within 2 s; in jsdom they took 15 ms to 0.7 s. Without the length bound, three fail (2.1 to 4.8 s); without the cell bound, the last takes 6.3 s and fails.
- The browser measurements of ADR-0022 were taken in headless Chromium (Playwright 1.63) with the rendering's output in a block of 320 px with the field's rules, on a machine loaded by other work; Firefox and WebKit were not measured.
- `pnpm check`: passed, 5524 unit tests with 2 skipped, and the performance tests.
- Smoke run on a fresh smoke stack with HealthyData `main` `7befee5`: 169 of 169 integration steps, and the GUI flows `properties.spec.ts` and `touch-shell-model.spec.ts` (13 tests) passed. No smoke step or GUI flow previews documentation; the new behaviour is covered by the unit and performance tests above.

## Known limitations and follow-up

- markdown-it still makes the cells that the bound then drops, so the parse of Markdown tables that it fills up costs about 0.05 s per kilobyte in the browser; the length bound holds that.
- Two places with long texts that this issue does not bound were found and have issues of their own: wrapping a long word of a name or a note's text on a view takes time that grows with the cube of its length (`wrapText` in `packages/notation/src/text.ts`, issue #474; a word of 10,000 characters took 54 s with the estimated measure), and the app-api's text of documentation for `${documentation}` in a label (`apps/app-api/src/models/markdown-text.ts`, issue #475) has markdown-it fill up Markdown tables too, about 0.1 s per kilobyte of such text on the server, for every read of a view that shows it.
