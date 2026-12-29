// The rule for the texts with a count over the catalogue (scripts/lib/text-counts.mjs, #367).

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

import { en } from '../../packages/texts/src/index.ts';
import { REPO_ROOT } from './healthydata.mjs';
import { COUNTS, judgeCounts, OTHER_VALUES, textsIn } from './text-counts.mjs';
import { keysOf } from './text-keys.mjs';

const CATALOGUE = textsIn(readFileSync(join(REPO_ROOT, 'packages/texts/src/en.ts'), 'utf8'));

/**
 * What the rule says of a catalogue of these lines.
 * @param {string[]} lines
 */
const judged = (...lines) =>
  judgeCounts(textsIn(`export const en = {\n${lines.join('\n')}\n} as const;`));

describe('a text with a count', () => {
  it('passes with a text for one beside it, or with the smallest count stated above it', () => {
    expect(
      judged(
        "issues: '{{count}} issues',",
        "issuesOne: '1 issue',",
        "title: 'New Relationships',",
        "titleOne: 'New Relationship',",
        '// Smallest count: 1,000 shown, the most that one answer holds.',
        "limited: 'The first {{shown}} of {{total}} matches are shown.',",
        "saving: 'Drawing the images ({{done}} of {{total}})',",
        "savingOne: 'Drawing the image ({{done}} of 1)',",
      ),
    ).toEqual([]);
  });

  it('passes as it is where the number stands apart from the words', () => {
    expect(
      judged(
        "views: 'Views ({{count}})',",
        "removed: 'Grants removed: {{count}}.',",
        "more: ', and {{count}} more',",
        "zoom: '{{percent}}%',",
      ),
    ).toEqual([]);
  });

  it('fails with neither, also when the smallest count is one or stands at another text', () => {
    const neither =
      'has a count, and neither a text for one beside it nor a smallest count above 1';
    expect(
      judged(
        'sheet: {',
        '// Smallest count: 2, as one object is named.',
        "selected: '{{count}} selected objects',",
        "issues: '{{count}} issues',",
        '},',
        "items: '{{name}} ({{count}} items)',",
        '// Smallest count: 1.',
        "wait: 'Try again in {{minutes}} minutes.',",
        "more: '{{count}} more views',",
      ),
    ).toEqual([
      `sheet.issues: ${neither}`,
      `items: ${neither}`,
      `wait: ${neither}`,
      `more: ${neither}`,
    ]);
  });

  it('fails for a text for one without a text for several, and for a name with `Several`', () => {
    expect(judged("countOne: '1 issue',", "titleSeveral: 'New Relationships',")).toEqual([
      'countOne: has no text for several beside it',
      'titleSeveral: is named for several: the text for one has the suffix, `One`',
    ]);
  });

  it('fails for a text for one that reads as several, or has the count as a value', () => {
    expect(
      judged(
        "issues: '{{count}} issues',",
        "issuesOne: '1 issues',",
        "title: 'New Relationships',",
        "titleOne: 'New Relationships',",
        "items: '{{count}} items',",
        "itemsOne: '{{count}} item',",
      ),
    ).toEqual([
      'issuesOne: reads as the text for several',
      'titleOne: reads as the text for several',
      'itemsOne: has the count as a value, where a text for one writes it out',
    ]);
  });

  it('fails for a value whose name says neither that it is a count nor that it is none', () => {
    expect(judged("limit: '{{copies}} copies',")).toEqual([
      'limit: {{copies}} is listed neither as a count nor as another value',
    ]);
  });

  it.each(['{{ count }}', '{{count, number}}', '{{view.count}}', '{{- count}}'])(
    'fails for a value written as %s, which the translators may fill in all the same',
    (value) => {
      expect(judged(`items: '${value} items',`)).toEqual([
        'items: has a value that is not written as `{{name}}`, which this check does not read',
      ]);
    },
  );
});

describe('the catalogue', () => {
  it('is read whole from its source', () => {
    expect(CATALOGUE.map(({ key }) => key).sort()).toEqual(keysOf(en).sort());
  });

  it('holds the rule in every text', () => {
    expect(judgeCounts(CATALOGUE)).toEqual([]);
  });

  it('uses every name that is listed, and none as a count and as another value', () => {
    const listed = [...COUNTS, ...OTHER_VALUES];
    expect(new Set(listed).size).toBe(listed.length);
    expect(
      listed.filter((name) => !CATALOGUE.some(({ text }) => text.includes(`{{${name}}}`))),
    ).toEqual([]);
  });
});
