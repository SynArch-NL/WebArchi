// Quick Add: its entries and its filter. Archi has no tests of NewElementHandler; the entries
// follow its code (archi-master/com.archimatetool.editor/src/com/archimatetool/editor/diagram/
// actions/NewElementHandler.java), and the filter the behaviour that Eclipse documents for
// SearchPattern with RULE_SUBSTRING_MATCH and DEFAULT_MATCH_RULES.

import { describe, expect, it } from 'vitest';

import {
  ELEMENT_TYPES,
  getViewpoint,
  NONE_VIEWPOINT,
  quickAddEntries,
  quickAddLabel,
  quickAddMatch,
  type QuickAddEntry,
} from '../src/index.ts';

const labels = (entries: readonly QuickAddEntry[]) => entries.map(quickAddLabel);

describe('the entries of Quick Add', () => {
  it('lists Other, the layers, and the Junction, then Note, Group, and Legend', () => {
    const entries = quickAddEntries(NONE_VIEWPOINT);
    const names = labels(entries);

    expect(entries).toHaveLength(ELEMENT_TYPES.length + 3);
    expect(names.slice(0, 4)).toEqual(['Location', 'Grouping', 'Resource', 'Capability']);
    expect(names.slice(-4)).toEqual(['Junction', 'Note', 'Group', 'Legend']);
    expect(names.indexOf('Business Actor')).toBeLessThan(names.indexOf('Application Component'));
    expect(names.indexOf('Equipment')).toBeLessThan(names.indexOf('Stakeholder'));
    expect(names.indexOf('Stakeholder')).toBeLessThan(names.indexOf('Work Package'));
  });

  it("limits the element types to the viewpoint's, as the palette does", () => {
    const names = labels(quickAddEntries(getViewpoint('organization')));

    expect(names).toEqual([
      'Location',
      'Grouping',
      'Business Actor',
      'Business Role',
      'Business Collaboration',
      'Business Interface',
      'Junction',
      'Note',
      'Group',
      'Legend',
    ]);
  });

  it('lists every element type when the viewpoint does not hide them', () => {
    expect(quickAddEntries(getViewpoint('organization'), false)).toEqual(
      quickAddEntries(NONE_VIEWPOINT),
    );
  });
});

describe('the filter of Quick Add', () => {
  it('shows everything for an empty filter', () => {
    expect(quickAddMatch('', 'Business Actor')).toEqual([]);
  });

  it('matches a part of the label without case, and marks it', () => {
    expect(quickAddMatch('actor', 'Business Actor')).toEqual([{ start: 9, end: 14 }]);
    expect(quickAddMatch('SINESS', 'Business Actor')).toEqual([{ start: 2, end: 8 }]);
    expect(quickAddMatch('actors', 'Business Actor')).toBeUndefined();
  });

  it('matches the starts of the words in camel case', () => {
    expect(quickAddMatch('BA', 'Business Actor')).toEqual([
      { start: 0, end: 1 },
      { start: 9, end: 10 },
    ]);
    expect(quickAddMatch('BuAc', 'Business Actor')).toEqual([
      { start: 0, end: 2 },
      { start: 9, end: 11 },
    ]);
    expect(quickAddMatch('BC', 'Business Actor')).toBeUndefined();
    expect(quickAddMatch('ba', 'Business Actor')).toBeUndefined();
    // A part of the label comes before camel case: "AC" is "Ac" in "Actor".
    expect(quickAddMatch('AC', 'Business Actor')).toEqual([{ start: 9, end: 11 }]);
  });

  it('reads * as any text and ? as one character, anywhere in the label', () => {
    expect(quickAddMatch('bus*or', 'Business Actor')).toEqual([
      { start: 0, end: 3 },
      { start: 12, end: 14 },
    ]);
    expect(quickAddMatch('b?s', 'Business Actor')).toEqual([{ start: 0, end: 3 }]);
    expect(quickAddMatch('*role', 'Business Role')).toEqual([{ start: 9, end: 13 }]);
    expect(quickAddMatch('x*y', 'Business Role')).toBeUndefined();
  });

  it('matches the whole label when the filter ends with a space or "<"', () => {
    expect(quickAddMatch('note ', 'Note')).toEqual([{ start: 0, end: 4 }]);
    expect(quickAddMatch('Note<', 'Note')).toEqual([{ start: 0, end: 4 }]);
    expect(quickAddMatch('actor ', 'Business Actor')).toBeUndefined();
    expect(quickAddMatch('b*r<', 'Business Actor')).toEqual([
      { start: 0, end: 1 },
      { start: 13, end: 14 },
    ]);
  });
});
