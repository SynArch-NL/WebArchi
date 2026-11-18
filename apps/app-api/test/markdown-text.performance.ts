// The text of documentation of the inputs of markdown-it's advisories, within the budget of a view.
// A performance file, run alone (docs/testing.md): next to the parallel unit tests, timed work took
// up to five times as long.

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
