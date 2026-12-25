// The XML that the exchange writer makes of a text (xml/write.ts).

import { describe, expect, it } from 'vitest';

import { element, writeXml } from '../src/xml/write.ts';

/** What the writer leaves of a text, in an element of its own. */
function written(text: string): string {
  const root = element('a');
  root.text = text;
  const xml = writeXml(root, '\n');
  return /<a(?: \/>|>([\s\S]*)<\/a>)/.exec(xml)?.[1] ?? '';
}

describe('the text of an element', () => {
  it.each([
    ['a', 'a'],
    [' \t\r\n a b \r\n', 'a b'],
    ['a  \t b', 'a  \t b'],
    // White space to JavaScript, not to XML.
    ['\u00A0a\u00A0', '\u00A0a\u00A0'],
    [' \t\n\r ', ''],
    ['', ''],
    // What XML does not allow goes first, and with it what shields the white space behind it.
    ['\u0000 a \u0000', 'a'],
  ])("is written without XML's white space at its ends: %j", (text, expected) => {
    expect(written(text)).toBe(expected);
  });

  it('is trimmed in one pass, however much white space it holds inside', () => {
    // It takes some milliseconds. The limit is far above that, for a busy machine.
    const text = `a${' '.repeat(120_000)}b`;
    const started = performance.now();
    expect(written(text)).toBe(text);
    expect(performance.now() - started).toBeLessThan(2_500);
  });
});
