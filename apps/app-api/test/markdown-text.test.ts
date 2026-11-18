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
