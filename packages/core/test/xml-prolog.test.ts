// Where the root element of an XML text begins (xml-prolog.ts).

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { imageFormat, imageSize, xmlRootStart } from '../src/index.ts';

/** What stands at the place where the function says that the root begins. */
const rootOf = (text: string, doctype = false) => text.slice(xmlRootStart(text, { doctype }));

describe('xmlRootStart', () => {
  it.each([
    ['a root at the start', '<a/>'],
    ['white space and a byte order mark', '\uFEFF \n\t<a/>'],
    ['the declaration', '<?xml version="1.0"?>\n<a/>'],
    ['another processing instruction', '<?xml-stylesheet href="a>b"?><?x?><a/>'],
    ['comments', '<!-- <b/> --> <!----><!-- - -- --><a/>'],
  ])('skips %s', (_what, text) => {
    expect(rootOf(text)).toBe('<a/>');
    expect(rootOf(text, true)).toBe('<a/>');
  });

  it.each([
    ['without a subset', '<!DOCTYPE a SYSTEM "a.dtd">'],
    ['with a subset', '<!DOCTYPE a [<!ENTITY b "c"> <!ENTITY d "]">] >'],
    ['with a comment behind it', '<!DOCTYPE a><!-- b -->'],
  ])('skips a document type declaration %s only where it is allowed', (_what, before) => {
    expect(rootOf(`${before}<a/>`, true)).toBe('<a/>');
    expect(rootOf(`${before}<a/>`)).toBe(`${before}<a/>`);
  });

  it.each(['<!-- a', '<?x a', '<!DOCTYPE a', '<!DOCTYPE a [ ]', '<!DOCTYPE a [ ] b>', 'text', ''])(
    'stops at a part that does not end or that is no such part: %j',
    (rest) => {
      expect(rootOf(` <?x?> ${rest}`, true)).toBe(rest);
    },
  );

  it('finds what a pattern of the same parts finds', () => {
    const parts = ['<?xml?>', '<!--', '-->', '<!DOCTYPE', '[', ']', '>', '<a', ' ', '\n', 'b', '-'];
    const pattern = /^(?:\s+|<\?xml[^>]*\?>|<!--[\s\S]*?-->|<!DOCTYPE[^[>]*(?:\[[\s\S]*?\])?\s*>)*/;
    fc.assert(
      fc.property(fc.array(fc.constantFrom(...parts), { maxLength: 14 }), (chosen) => {
        const text = chosen.join('');
        expect(xmlRootStart(text, { doctype: true })).toBe(pattern.exec(text)?.[0].length);
      }),
      { numRuns: 5_000 },
    );
  });
});

// The cost grows with the length of the text alone: each of these takes some milliseconds. The limit
// is far above that, for a busy machine.
describe('the cost of telling what an image is', () => {
  const LIMIT_MS = 2_500;
  const bytes = (text: string) => new TextEncoder().encode(text);
  const timed = (work: () => unknown) => {
    const started = performance.now();
    expect(work()).toBeUndefined();
    return performance.now() - started;
  };

  it.each([
    ['white space in a declaration', `<!DOCTYPE${' '.repeat(120_000)}`],
    ['brackets in a declaration', `<!DOCTYPE a [${'] '.repeat(50_000)}`],
  ])('stays within one pass over %s', (_what, text) => {
    expect(timed(() => imageFormat(bytes(text)))).toBeLessThan(LIMIT_MS);
  });

  it.each([
    ['digits', '1'.repeat(40_000)],
    ['white space', `1${' '.repeat(120_000)}`],
  ])('stays within one pass over a length of %s', (_what, value) => {
    const svg = bytes(`<svg width="${value}!" height="1"/>`);
    expect(timed(() => imageSize(svg))).toBeLessThan(LIMIT_MS);
  });
});
