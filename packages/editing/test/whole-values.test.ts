// What the own edits left of a value that is stored as a whole (`OwnVersions.left`, #570): an edit of a
// part of it, made on the read from before them, is made on that, at the version after them; and on what
// was read, at the version of the read, when an own edit does not say what it left.

import type { Operation } from '@webarchi/app-api-client';
import type { AppearanceDefaults, ArmSettings } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import { AS_READ, OwnVersions, type Wholes } from '../src/own-versions.ts';

const model = { kind: 'model' } as const;
const legend = { kind: 'component', id: 'legend' } as const;
const other = { kind: 'component', id: 'other' } as const;
type Target = typeof model | typeof legend | typeof other;

const arm: ArmSettings = {
  useNestedConnections: true,
  createRelationWhenAddingNewElement: true,
  createRelationWhenAddingModelTreeElement: true,
  createRelationWhenMovingElement: true,
  newRelationsTypes: [],
  newReverseRelationsTypes: [],
  hiddenRelationsTypes: [],
};
const defaults: AppearanceDefaults = {
  fillColours: {},
  figures: {},
  elementLineColour: null,
  connectionLineColour: null,
  deriveElementLineColours: true,
};
const options = {
  elements: true,
  relations: true,
  specializationElements: false,
  specializationRelations: false,
  rowsPerColumn: 15,
  widthOffset: 0,
  colorScheme: 1,
  sortMethod: 0,
};

/** An own edit of an object, at the version that it expects. */
type Edit = (expected: string) => Exclude<Operation, { type: 'compound' }>;
const setArm =
  (useNestedConnections: boolean): Edit =>
  (expected) => ({
    type: 'setArmSettings',
    settings: {
      ...arm,
      useNestedConnections,
      newRelationsTypes: [],
      newReverseRelationsTypes: [],
      hiddenRelationsTypes: [],
    },
    expected,
  });
const setFill =
  (BusinessActor?: string): Edit =>
  (expected) => ({
    type: 'setAppearanceDefaults',
    defaults: { ...defaults, fillColours: BusinessActor === undefined ? {} : { BusinessActor } },
    expected,
  });
const setSort =
  (sortMethod: number, target: typeof legend | typeof other = legend): Edit =>
  (expected) => ({
    type: 'setFormat',
    target,
    formats: { legend: { ...options, sortMethod } },
    expected,
  });
const setWidth: Edit = (expected) => ({
  type: 'setFormat',
  target: legend,
  formats: { lineWidth: 3 },
  expected,
});

/** The own edits of an object, each of which leads from its version to the next, from v1 on. */
const edited = (target: Target, ...edits: readonly Edit[]) => {
  const own = new OwnVersions();
  edits.forEach((edit, index) => {
    own.record(edit(`v${String(index + 1)}`), [{ target, version: `v${String(index + 2)}` }]);
  });
  return own;
};

/** A value as read at v1, an own edit of a part of it, what gives that back, and one of something else. */
interface Case {
  readonly name: string;
  readonly target: Target;
  readonly read: Wholes;
  readonly edit: Edit;
  readonly back: Edit;
  readonly after: Wholes;
  readonly another: Edit;
}
const legendRead = { legend: options, lineWidth: 1 };
const cases: readonly Case[] = [
  {
    name: 'the ARM settings',
    target: model,
    read: { arm },
    edit: setArm(false),
    back: setArm(true),
    after: { arm: { ...arm, useNestedConnections: false } },
    another: (expected) => ({ type: 'setPurpose', purpose: 'p', expected }),
  },
  {
    name: 'the appearance defaults',
    target: model,
    read: { appearance: defaults },
    edit: setFill('#ff0000'),
    back: setFill(),
    after: { appearance: { ...defaults, fillColours: { BusinessActor: '#ff0000' } } },
    another: (expected) => ({ type: 'rename', target: model, name: 'x', expected }),
  },
  {
    name: 'the formats',
    target: legend,
    read: legendRead,
    edit: setSort(1),
    back: setSort(0),
    after: { ...legendRead, legend: { ...options, sortMethod: 1 } },
    another: (expected) => ({ type: 'rename', target: legend, name: 'x', expected }),
  },
];

describe.each(cases)(
  'what the own edits left of $name',
  ({ target, read, edit, back, after, another }) => {
    const left = (own: OwnVersions, version = 'v1', value = read) =>
      own.left(target, version, value);

    it('is what was read without an own edit of the object, as after one that was refused', () => {
      expect(left(edited(target))).toEqual({ value: read, version: 'v1' });
      expect(AS_READ(target, 'v1', read)).toEqual({ value: read, version: 'v1' });
    });

    it('is what the last of them left, at the version after every own edit', () => {
      expect(left(edited(target, edit))).toEqual({ value: after, version: 'v2' });
      expect(left(edited(target, another, edit, another))).toEqual({ value: after, version: 'v4' });
      expect(left(edited(target, edit, back))).toEqual({ value: read, version: 'v3' });
      // Of one read after the edit, only what came since is followed; of what someone else left, nothing.
      expect(left(edited(target, edit, another), 'v2', after)).toEqual({
        value: after,
        version: 'v3',
      });
      expect(left(edited(target, edit), 'theirs')).toEqual({ value: read, version: 'theirs' });
    });

    it('is what an Undo or a Redo left', () => {
      const own = edited(target, another, edit);
      own.followStep(back('v3'), [{ target, version: 'v2' }]);
      expect(left(own)).toEqual({ value: read, version: 'v2' });
      own.followStep(edit('v2'), [{ target, version: 'v3' }]);
      expect(left(own)).toEqual({ value: after, version: 'v3' });
    });

    it('is what was read once a conflict, or an Undo without an answer, ended the following', () => {
      const own = edited(target, another, edit);
      // One that was built on an older version says nothing of the last one.
      own.forget([{ target, expected: 'v1' }]);
      expect(left(own)).toEqual({ value: after, version: 'v3' });
      own.forget([{ target, expected: 'v3' }]);
      expect(left(own)).toEqual({ value: read, version: 'v1' });
      expect(left(own, 'v2')).toEqual({ value: read, version: 'v2' });
    });

    it('is what was read, for a conflict, after an own import, which does not say what it left', () => {
      const own = edited(target, edit);
      own.record({ type: 'importModel', file: '', update: true, updateAll: true }, [
        { target, version: 'v3', previous: 'v2' },
      ]);
      expect(left(own)).toEqual({ value: read, version: 'v1' });
    });
  },
);

describe('what the own edits left of the formats of a component', () => {
  it('is each format that one of them named, and the others as read', () => {
    expect(edited(legend, setSort(1), setWidth).left(legend, 'v1', legendRead).value).toEqual({
      legend: { ...options, sortMethod: 1 },
      lineWidth: 3,
    });
  });

  it('is its own, of an edit of several components', () => {
    const own = new OwnVersions();
    own.record({ type: 'compound', operations: [setSort(1)('v1'), setSort(0, other)('w1')] }, [
      { target: legend, version: 'v2' },
      { target: other, version: 'w2' },
    ]);
    const sortOf = (target: Target, version: string) =>
      own.left(target, version, legendRead).value.legend.sortMethod;
    expect([sortOf(legend, 'v1'), sortOf(other, 'w1')]).toEqual([1, 0]);
  });
});
