// The text of documentation in Markdown against what Archi's own conversion gives: the cases in
// fixtures/markdown-text/cases.md, and the text that commonmark-java 0.30 with Archi's settings
// made of each (expected.txt, by MarkdownTextOracle.java; see the README there).

import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { markdownText } from '../src/models/markdown-text.ts';

const SEPARATOR = '\n=====\n';

/**
 * Where WebArchi differs from Archi on purpose: markdown-it, which the web app also renders
 * documentation with, links an address that starts with "www." only when it has a scheme.
 */
const deviation = (text: string) => text.replaceAll('http://www.example.com', 'www.example.com');
const read = (name: string) =>
  readFileSync(new URL(`fixtures/markdown-text/${name}`, import.meta.url), 'utf8').split(SEPARATOR);

describe('the text of Markdown documentation', () => {
  const cases = read('cases.md');
  const expected = read('expected.txt');

  it('has a recorded text for every case', () => {
    // The recording ends with a separator.
    expect(expected).toHaveLength(cases.length + 1);
  });

  it.each(cases.map((source, index) => [index, source, expected[index] ?? '']))(
    'case %i is the text that Archi makes of it',
    (_index, source, text) => {
      expect(markdownText(source)).toBe(deviation(text));
    },
  );

  it('keeps a single tilde, which only commonmark-java takes as strikethrough', () => {
    expect(markdownText('~one~')).toBe('~one~');
  });
});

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
