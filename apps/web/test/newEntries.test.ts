// @vitest-environment happy-dom

// What the touch shell's picker offers to create (touch-shell-plan §2.4, #171): the element types
// of the viewpoint in the order of Quick Add, the model's specializations of them, and the types
// used last first.

import { afterEach, describe, expect, it } from 'vitest';

import {
  newEntries,
  profileKey,
  recentTypes,
  rememberType,
  typeKey,
} from '../src/touch/newEntries.ts';

const PROFILES = [
  { id: 'p2', name: 'Web shop', conceptType: 'ApplicationComponent' },
  { id: 'p1', name: 'CRM suite', conceptType: 'ApplicationComponent' },
  { id: 'p3', name: 'Partner', conceptType: 'BusinessActor' },
  { id: 'p4', name: 'Feeds', conceptType: 'FlowRelationship' },
];

afterEach(() => {
  window.localStorage.clear();
});

describe("the picker's new entries", () => {
  it("lists the view's own objects, the element types in the order of Quick Add, then the specializations by name", () => {
    const entries = newEntries(undefined, PROFILES);
    // Note, Group, and Legend first (#174), which take no name.
    expect(entries.slice(0, 3).map((entry) => [entry.label, entry.object])).toEqual([
      ['Note', { eClass: 'DiagramModelNote' }],
      ['Group', { eClass: 'DiagramModelGroup' }],
      ['Legend', { eClass: 'DiagramModelNote', legend: true }],
    ]);
    expect(entries[3]).toEqual({
      key: 'type:Location',
      elementType: 'Location',
      label: 'Location',
    });
    expect(entries.findIndex((entry) => entry.elementType === 'Junction')).toBeLessThan(
      entries.findIndex((entry) => entry.profile !== undefined),
    );
    expect(
      entries.filter((entry) => entry.profile !== undefined).map((entry) => entry.label),
    ).toEqual(['CRM suite', 'Partner', 'Web shop']);
    expect(entries.some((entry) => entry.elementType.endsWith('Relationship'))).toBe(false);
  });

  it("keeps to the view's viewpoint, for types and specializations alike", () => {
    const entries = newEntries('application_cooperation', PROFILES);
    expect(entries.some((entry) => entry.elementType === 'BusinessActor')).toBe(false);
    expect(entries.some((entry) => entry.elementType === 'ApplicationComponent')).toBe(true);
    expect(
      entries.filter((entry) => entry.profile !== undefined).map((entry) => entry.label),
    ).toEqual(['CRM suite', 'Web shop']);
  });

  it('puts the entries used last first, newest first, and forgets what is not offered', () => {
    rememberType(typeKey('BusinessActor'));
    rememberType(profileKey('p1'));
    rememberType(typeKey('Gone'));
    expect(recentTypes()).toEqual(['type:Gone', 'profile:p1', 'type:BusinessActor']);
    const entries = newEntries(undefined, PROFILES, recentTypes());
    expect(entries.slice(0, 2).map((entry) => entry.key)).toEqual([
      'profile:p1',
      'type:BusinessActor',
    ]);
    expect(entries.filter((entry) => entry.key === 'type:BusinessActor')).toHaveLength(1);
    expect(entries).toHaveLength(newEntries(undefined, PROFILES).length);
  });

  it('keeps at most five entries used last', () => {
    for (const type of ['A', 'B', 'C', 'D', 'E', 'F', 'B']) {
      rememberType(typeKey(type));
    }
    expect(recentTypes()).toEqual(['type:B', 'type:F', 'type:E', 'type:D', 'type:C']);
  });
});
