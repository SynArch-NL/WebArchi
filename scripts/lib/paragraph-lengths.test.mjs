// The length of the paragraphs of the reference documents (scripts/lib/paragraph-lengths.mjs,
// #310, #332), and its list of the paragraphs over the length, which only shrinks. The script that
// runs it is tested in check-docs.test.mjs.

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { REPO_ROOT } from './healthydata.mjs';
import { OVER_LONG_LIST, paragraphProblems, paragraphsOf } from './paragraph-lengths.mjs';

/**
 * The paragraphs and cells over the length in all the documents of the list together. It only
 * goes down: #310 shortens them, and nothing is added.
 */
const OVER_LONG = 53;

describe('the paragraphs of a document', () => {
  it('are the runs of lines, the items, the headings, and the cells, without code', () => {
    const text = [
      '# Title',
      '',
      'A paragraph',
      'wrapped.',
      '',
      '- an item',
      '  that goes on',
      '- another',
      '',
      '| Route | Calls |',
      '| --- | :-: |',
      '| `GET /a` | 1 \\| 2 |',
      '',
      '```text',
      'a line of code that is no paragraph',
      '```',
      '> a quote',
    ].join('\n');
    expect(paragraphsOf(text)).toEqual([
      { line: 1, length: 7 },
      { line: 3, length: 20 },
      { line: 6, length: 22 },
      { line: 8, length: 9 },
      { line: 10, length: 5 },
      { line: 10, length: 5 },
      { line: 12, length: 8 },
      { line: 12, length: 6 },
      { line: 17, length: 9 },
    ]);
  });

  it('over the length are found, and a number that differs from the listed one is a problem', () => {
    const long = 'x'.repeat(1001);
    const documents = new Map([
      ['a.md', `${long}\n\nshort\n`],
      ['b.md', `| ${long} |\n`],
      ['c.md', 'short\n'],
    ]);
    expect(paragraphProblems({ 'a.md': 1, 'b.md': 0, 'c.md': 1, 'd.md': 0 }, documents)).toEqual({
      overLong: [
        { document: 'a.md', line: 1, length: 1001 },
        { document: 'b.md', line: 1, length: 1001 },
      ],
      problems: [
        'b.md: 1 paragraphs or cells over 1000 characters, 0 listed: shorten the new ones (#310)',
        `c.md: 0 paragraphs or cells over 1000 characters, 1 listed: lower its number in ${OVER_LONG_LIST}`,
        `d.md: the document is gone; take it off ${OVER_LONG_LIST}`,
      ],
    });
  });
});

describe('the list of the paragraphs over the length', () => {
  /** @type {Record<string, number>} */
  const listed = JSON.parse(readFileSync(join(REPO_ROOT, OVER_LONG_LIST), 'utf8'));

  it('names the reference documents of #310, sorted', () => {
    expect(Object.keys(listed)).toEqual([
      'AGENTS.md',
      'docs/adr/README.md',
      'docs/development-agreements.md',
      'docs/testing.md',
      'infra/docker/README.md',
    ]);
  });

  it('only shrinks', () => {
    expect(Object.values(listed).reduce((sum, count) => sum + count, 0)).toBe(OVER_LONG);
  });
});
