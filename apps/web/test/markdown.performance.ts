// @vitest-environment jsdom
// The web's rendering of the inputs of markdown-it's advisories, in jsdom as the other Markdown
// tests (DOMPurify sanitises wrongly in happy-dom). A performance file, run alone (docs/testing.md):
// next to the parallel unit tests, timed work took up to five times as long.

import { describe, expect, it } from 'vitest';

import { renderMarkdown } from '../src/markdown.ts';

/**
 * The inputs of markdown-it's advisories, as the app-api's test of the documentation's text has
 * them: an unclosed link title (GHSA-gfr2-rv44-r23c) and, with HTML enabled, the four HTML openers
 * without their end (GHSA-vfgh-jcmw-g37q). With 15.0.2 each took between 6 and 20 s, in which the
 * browser's tab did nothing else; with 15.0.3 at most 0.7 s, growing with the length.
 */
const ADVISORY_INPUTS = [
  ['an unclosed title', '[a]: /u "' + 'x\n'.repeat(200_000)],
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
