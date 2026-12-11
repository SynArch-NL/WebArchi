// The text of documentation of the inputs of markdown-it's advisories, within the budget of a view.
// A performance file, run alone (docs/testing.md): next to the parallel unit tests, timed work took
// up to five times as long.

import { MARKDOWN_EMPTY_END_CELLS } from '@webarchi/core';
import MarkdownIt from 'markdown-it';
import { describe, expect, it } from 'vitest';

import { markdownText } from '../src/models/markdown-text.ts';

/**
 * The inputs of markdown-it's advisories: a link reference definition whose title is never closed
 * (GHSA-gfr2-rv44-r23c), and, with HTML enabled, the four HTML openers repeated without their end
 * inside a paragraph (GHSA-vfgh-jcmw-g37q). Documentation comes from editors and imported files,
 * and a view's read renders it for every label that shows `${documentation}`, so one such text
 * could hold up the app-api.
 *
 * Each size took between 6 and 20 s with 15.0.2 and takes at most 0.7 s with 15.0.3, whose time
 * grows with the length: most of that is the brackets of the CDATA openers, as in any text.
 */
const ADVISORY_INPUTS = [
  ['an unclosed title', '[a]: /u "' + 'x\n'.repeat(200_000)],
  ['unclosed comments', 'x ' + '<!--'.repeat(64_000)],
  ['unclosed processing instructions', 'x ' + '<?x'.repeat(128_000)],
  ['unclosed declarations', 'x ' + '<!A'.repeat(64_000)],
  ['unclosed CDATA sections', 'x ' + '<![CDATA['.repeat(64_000)],
] as const;

describe('the text of documentation that markdown-it once took quadratic time for', () => {
  it.each(ADVISORY_INPUTS)('writes %s within the budget of a view', (_name, source) => {
    const started = performance.now();
    markdownText(source);
    // A view opens within 2 s (development agreements §9).
    expect(performance.now() - started).toBeLessThan(2000);
  });
});

/** A Markdown table of 256 columns whose 260 rows of one cell markdown-it fills up to its bound. */
const FILLING_TABLE = `|${'x|'.repeat(256)}\n|${'-|'.repeat(256)}\n${'|x\n'.repeat(260)}\n`;

describe('the text of documentation with Markdown tables that markdown-it fills up (issue #475)', () => {
  // Every token of a block comes from the block state's `push`, so its calls count the work of the
  // parse, whatever the machine's load (#460). markdown-it fills each of the 260 short rows of a
  // table to the 256 columns of its head: 100 kB of such tables made 11 million tokens, took 9.7 s,
  // and 200 kB ran the app-api out of memory. With the bound on the empty cells at the ends of rows
  // (10,000 per text, as the web), the tokens are those of the cells written in the text, which
  // are fewer than its characters, and of the cells within the bound; the text written stays
  // within twice the bound's cells (a bar and a space each) beyond what the source holds.
  it('writes 100 kB of them with work that grows with the text, not with the head', () => {
    const source = FILLING_TABLE.repeat(Math.ceil(100_000 / FILLING_TABLE.length));
    expect(source.length).toBeGreaterThanOrEqual(100_000);
    // Counted, not spied on: a spy would keep the arguments of every call.
    const state = new MarkdownIt().block.State.prototype;
    // eslint-disable-next-line @typescript-eslint/unbound-method -- called with its own state below
    const push = state.push;
    let tokens = 0;
    state.push = function (...args) {
      tokens += 1;
      return push.apply(this, args);
    };
    try {
      const text = markdownText(source);
      expect(tokens).toBeGreaterThan(0);
      expect(tokens).toBeLessThanOrEqual(3 * (source.length + MARKDOWN_EMPTY_END_CELLS));
      expect(text.length).toBeLessThanOrEqual(source.length + 2 * MARKDOWN_EMPTY_END_CELLS);
    } finally {
      state.push = push;
    }
  });
});
