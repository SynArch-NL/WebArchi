// @vitest-environment jsdom
// The web's rendering of the inputs of markdown-it's advisories, in jsdom as the other Markdown
// tests (DOMPurify sanitises wrongly in happy-dom). A performance file, run alone (docs/testing.md):
// next to the parallel unit tests, timed work took up to five times as long.

import { MARKDOWN_EMPTY_END_CELLS } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import { renderMarkdown } from '../src/markdown.ts';
import { PREVIEW_LENGTH, previewedText } from '../src/model/markdownPreview.ts';

/**
 * The inputs of markdown-it's advisories, as the app-api's test of the documentation's text has
 * them: an unclosed link title (GHSA-gfr2-rv44-r23c) and, with HTML enabled, the four HTML openers
 * without their end (GHSA-vfgh-jcmw-g37q). With 15.0.2 each took between 6 and 20 s, in which the
 * browser's tab did nothing else; with 15.0.3 at most 0.7 s, growing with the length. The lines of
 * the unclosed title are a code span here: as plain text each would end with a line break (#355),
 * and the time would be that of sanitising 200,000 of them. In the span, 15.0.2 takes 29 s for it.
 */
const ADVISORY_INPUTS = [
  ['an unclosed title', '[a]: /u "`' + 'x\n'.repeat(200_000) + '`'],
  ['unclosed comments', 'x ' + '<!--'.repeat(64_000)],
  ['unclosed processing instructions', 'x ' + '<?x'.repeat(128_000)],
  ['unclosed declarations', 'x ' + '<!A'.repeat(64_000)],
  ['unclosed CDATA sections', 'x ' + '<![CDATA['.repeat(64_000)],
] as const;

describe('documentation that markdown-it once took quadratic time for', () => {
  it.each(ADVISORY_INPUTS)('renders %s within 2 s', (_name, source) => {
    const started = performance.now();
    renderMarkdown(source);
    // The bound of the app-api's test, the budget of a view's opening (development agreements §9):
    // the web has no budget of its own for showing documentation.
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

/** A text of about a megabyte, a hundred times the preview's bound, of one piece repeated. */
const long = (piece: string) => piece.repeat(Math.ceil(1_000_000 / piece.length));

/** A Markdown table of 256 columns whose rows of one cell markdown-it fills up to its bound. */
const fillingTable = `|${'x|'.repeat(256)}\n|${'-|'.repeat(256)}\n${'|x\n'.repeat(260)}\n`;

/** A table whose first row holds cells that span 12 columns each, with rows of one cell below. */
const spanTable = (head: number) =>
  `<table><tr>${'<td colspan="12">x</td>'.repeat(head)}</tr>${long('<tr><td>x</td></tr>')}`;

/**
 * The texts whose rendering costs time that grows faster than their length in a browser (ADR-0022,
 * issue #354): a run of tags that are not listed, which go and leave their text; images that show
 * as their description alone, outside a link (an address that is no web address) and inside one;
 * `a` that are no links; a table whose grid grows with its spans and its rows; and Markdown tables
 * with a wide head and short rows, which markdown-it fills up with empty cells. Each is far longer
 * than the preview renders.
 */
const SLOW_SHAPES = [
  ['tags that are not listed', long('<font>x</font>')],
  ['unknown tags', long('<x>y</x>')],
  ['images that are no web address', long('![x](#) ')],
  ['images inside links', long('[![x](https://example.org/i)](https://example.org/) ')],
  ['links that are no links', long('[x](#p) ')],
  ['a table with spans', spanTable(400)],
  ['Markdown tables whose short rows are filled up', long(fillingTable)],
] as const;

describe('documentation longer than the preview renders (issue #354)', () => {
  // What the browser's tab spends on these texts is laying out the output, which jsdom does not do,
  // so the time taken here says little, and a loaded machine stretches it (#460). The cases measure
  // the work instead. The text of the output, white space aside, comes from the text rendered and
  // so stays within the preview's bound: without the cut it is 19,000 to 125,000 characters, and
  // the filled tables exhaust the worker's memory. Every element of the output but the empty cells
  // that markdown-it adds stands for at least one character of the text rendered: without the bound
  // on those cells, the filled tables make 330,000 elements.
  it.each(SLOW_SHAPES)('renders a bounded preview of %s', (_name, source) => {
    expect(source.length).toBeGreaterThan(90 * PREVIEW_LENGTH);
    const output = document.createElement('div');
    output.innerHTML = renderMarkdown(previewedText(source));
    expect(output.textContent.replace(/\s/g, '').length).toBeLessThanOrEqual(PREVIEW_LENGTH);
    expect(output.querySelectorAll('*').length).toBeLessThanOrEqual(
      PREVIEW_LENGTH + MARKDOWN_EMPTY_END_CELLS,
    );
  });
});
