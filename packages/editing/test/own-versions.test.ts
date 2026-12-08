// The versions of this client's own edits (own-versions.ts): an edit that expects a version
// that the client's own edit replaced expects the version after it, also of an object that the
// own edit changed without expecting its version (issue #365); an undo or redo makes the object's
// own changes forgotten.

import type { Operation } from '@webarchi/app-api-client';
import { describe, expect, it } from 'vitest';

import { expectations, OwnVersions } from '../src/own-versions.ts';

const actor = { kind: 'concept', id: 'a' } as const;
const role = { kind: 'concept', id: 'r' } as const;
const rename = (expected: string, target: typeof actor | typeof role = actor): Operation => ({
  type: 'rename',
  target,
  name: 'x',
  expected,
});

describe("the versions of this client's own edits", () => {
  it('leaves an edit alone when nothing of its object was changed by this client', () => {
    const own = new OwnVersions();
    expect(own.rebase(rename('v1'))).toEqual(rename('v1'));
  });

  it('follows its own changes, also over several edits in a row', () => {
    const own = new OwnVersions();
    own.record(rename('v1'), [{ target: actor, version: 'v2' }]);
    expect(own.rebase(rename('v1'))).toEqual(rename('v2'));
    own.record(rename('v2'), [{ target: actor, version: 'v3' }]);
    expect(own.rebase(rename('v1'))).toEqual(rename('v3'));
    expect(own.rebase(rename('v2'))).toEqual(rename('v3'));
    expect(own.rebase(rename('v3'))).toEqual(rename('v3'));
    // Another object, and a version that someone else made, stay as they are.
    expect(own.rebase(rename('v1', role))).toEqual(rename('v1', role));
    expect(own.rebase(rename('theirs'))).toEqual(rename('theirs'));
  });

  it('forgets the changes of an object that an undo or redo changed', () => {
    const own = new OwnVersions();
    own.record(rename('v1'), [{ target: actor, version: 'v2' }]);
    own.forget([{ target: actor }]);
    expect(own.rebase(rename('v1'))).toEqual(rename('v1'));
  });

  it('finds and replaces the versions of the operations of a compound', () => {
    const compound: Operation = {
      type: 'compound',
      operations: [
        rename('v1') as Extract<Operation, { type: 'rename' }>,
        { type: 'setPurpose', purpose: 'p', expected: 'm1' },
        { type: 'move', moves: [{ target: role, expected: 'r1', folder: 'f' }] },
        { type: 'delete', targets: [{ target: { kind: 'view', id: 'v' }, expected: 'w1' }] },
        { type: 'createFolder', parent: 'f', id: 'id-new' },
      ],
    };
    expect(expectations(compound).map((each) => each.expected)).toEqual(['v1', 'm1', 'r1', 'w1']);
    const own = new OwnVersions();
    own.record(compound, [
      { target: actor, version: 'v2' },
      { target: { kind: 'model' }, version: 'm2' },
      { target: role, version: 'r2' },
      { target: { kind: 'view', id: 'v' }, version: 'w2' },
    ]);
    expect(expectations(own.rebase(compound)).map((each) => each.expected)).toEqual([
      'v2',
      'm2',
      'r2',
      'w2',
    ]);
  });

  it("does not move a model's ARM settings on over an own change of them, which they would undo", () => {
    const model = { kind: 'model' } as const;
    const settings = {
      useNestedConnections: true,
      createRelationWhenAddingNewElement: true,
      createRelationWhenAddingModelTreeElement: true,
      createRelationWhenMovingElement: true,
      newRelationsTypes: [],
      newReverseRelationsTypes: [],
      hiddenRelationsTypes: [],
    };
    const arm = (expected: string): Operation => ({ type: 'setArmSettings', settings, expected });
    const answered = [{ target: model, version: 'm2' }];
    const own = new OwnVersions();
    own.record(arm('m1'), answered);
    expect(own.rebase(arm('m1'))).toEqual(arm('m1'));
    // Over an own change of another field of the model, they are moved on.
    const purpose = new OwnVersions();
    purpose.record({ type: 'setPurpose', purpose: 'p', expected: 'm1' }, answered);
    expect(purpose.rebase(arm('m1'))).toEqual(arm('m2'));
  });

  it('moves on only an edit that does not depend on what the own edits changed', () => {
    const at = (expected: string) => ({ target: actor, expected });
    const setValue: Operation = { type: 'setProperty', ...at('v1'), index: 0, value: 'new' };
    const replaceList: Operation = {
      type: 'setProperties',
      ...at('v1'),
      properties: [
        { key: 'a', value: 'old' },
        { key: 'b', value: '' },
      ],
    };
    const addAt: Operation = { type: 'addProperty', ...at('v1'), index: 1, key: '', value: '' };
    const addAtEnd: Operation = { type: 'addProperty', ...at('v1'), key: '', value: '' };
    const sort: Operation = { type: 'sortProperties', ...at('v1') };
    const answered = [{ target: actor, version: 'v2' }];

    // After an own value: a list built from the read would put the old value back.
    const values = new OwnVersions();
    values.record(setValue, answered);
    expect(values.rebase(replaceList)).toEqual(replaceList);
    expect(values.rebase({ ...setValue, value: 'newer' })).toMatchObject({ expected: 'v2' });
    expect(values.rebase(addAt)).toMatchObject({ expected: 'v2' });
    expect(values.rebase(rename('v1'))).toEqual(rename('v2'));

    // After an own change of the list: a place may name another property now.
    const list = new OwnVersions();
    list.record(addAtEnd, answered);
    expect(list.rebase(setValue)).toEqual(setValue);
    expect(list.rebase(addAt)).toEqual(addAt);
    expect(list.rebase(replaceList)).toEqual(replaceList);
    expect(list.rebase(addAtEnd)).toMatchObject({ expected: 'v2' });
    expect(list.rebase(sort)).toMatchObject({ expected: 'v2' });
    expect(list.rebase(rename('v1'))).toEqual(rename('v2'));

    // After an own rename: the properties are as they were read.
    const fields = new OwnVersions();
    fields.record(rename('v1'), answered);
    expect(fields.rebase(replaceList)).toMatchObject({ expected: 'v2' });
    expect(fields.rebase(setValue)).toMatchObject({ expected: 'v2' });

    // What led to a version adds up over edits in a row.
    const both = new OwnVersions();
    both.record(rename('v1'), answered);
    both.record({ ...setValue, expected: 'v2' }, [{ target: actor, version: 'v3' }]);
    expect(both.rebase(replaceList)).toEqual(replaceList);
    expect(both.rebase(rename('v1'))).toEqual(rename('v3'));
  });

  describe('the operations on the properties, each after each as an own edit', () => {
    const at = (expected: string) => ({ target: actor, expected });
    const list = [{ key: 'a', value: 'old' }];
    const operations = {
      setProperty: { type: 'setProperty', ...at('v1'), index: 0, value: 'new' },
      removeProperty: { type: 'removeProperty', ...at('v1'), index: 0 },
      moveProperty: { type: 'moveProperty', ...at('v1'), from: 0, to: 1 },
      addPropertyAtPlace: { type: 'addProperty', ...at('v1'), index: 1, key: '', value: '' },
      addPropertyAtEnd: { type: 'addProperty', ...at('v1'), key: '', value: '' },
      sortProperties: { type: 'sortProperties', ...at('v1') },
      setProperties: { type: 'setProperties', ...at('v1'), properties: list },
      rename: rename('v1'),
    } as const satisfies Record<string, Operation>;
    type Name = keyof typeof operations;

    // An own change of the list: a place may name another property now, and a whole list built
    // from the read would put back what the change did. What names no place is moved on.
    const afterTheList: readonly Name[] = [
      'setProperty',
      'removeProperty',
      'moveProperty',
      'addPropertyAtPlace',
      'setProperties',
    ];
    /** Per own edit, the edits that keep their version after it and so meet the conflict. */
    const keptAfter: Readonly<Record<Name, readonly Name[]>> = {
      // An own value: the places are as read; only a whole list would put the old value back.
      setProperty: ['setProperties'],
      removeProperty: afterTheList,
      moveProperty: afterTheList,
      addPropertyAtPlace: afterTheList,
      addPropertyAtEnd: afterTheList,
      sortProperties: afterTheList,
      setProperties: afterTheList,
      // An own rename: the properties are as they were read.
      rename: [],
    };
    const names = Object.keys(operations) as Name[];

    it.each(names.flatMap((own) => names.map((next) => ({ own, next }))))(
      'after an own $own, a $next built on the earlier read',
      ({ own, next }) => {
        const versions = new OwnVersions();
        versions.record(operations[own], [{ target: actor, version: 'v2' }]);
        const kept = keptAfter[own].includes(next);
        expect(versions.rebase(operations[next])).toEqual({
          ...operations[next],
          expected: kept ? 'v1' : 'v2',
        });
      },
    );
  });

  it("follows an own change of the model's appearance defaults in the next edit of the model", () => {
    const model = { kind: 'model' } as const;
    const defaults = {
      fillColours: {},
      figures: {},
      elementLineColour: null,
      connectionLineColour: null,
      deriveElementLineColours: true,
    };
    const appearance = (expected: string, fill = '#ff0000'): Operation => ({
      type: 'setAppearanceDefaults',
      defaults: { ...defaults, fillColours: { BusinessActor: fill } },
      expected,
    });
    const purpose = (expected: string): Operation => ({
      type: 'setPurpose',
      purpose: 'p',
      expected,
    });
    const renameModel = (expected: string): Operation => ({
      type: 'rename',
      target: model,
      name: 'x',
      expected,
    });
    expect(expectations(appearance('m1'))).toEqual([
      { target: model, expected: 'm1', type: 'setAppearanceDefaults' },
    ]);

    // Two edits in a row: the defaults, and then another field of the model before it is read
    // again, which would otherwise meet the own change as a conflict.
    const own = new OwnVersions();
    own.record(appearance('m1'), [{ target: model, version: 'm2' }]);
    expect(own.rebase(purpose('m1'))).toEqual(purpose('m2'));
    expect(own.rebase(renameModel('m1'))).toEqual(renameModel('m2'));
    // The defaults a second time are all built from the read: moved on, they would put back what
    // the first edit changed. They keep their version and meet the conflict, as the ARM settings.
    expect(own.rebase(appearance('m1', '#00ff00'))).toEqual(appearance('m1', '#00ff00'));

    // The other way round: the defaults after an own change of another field are moved on.
    const fields = new OwnVersions();
    fields.record(purpose('m1'), [{ target: model, version: 'm2' }]);
    expect(fields.rebase(appearance('m1'))).toEqual(appearance('m2'));
    // So are they after an own change of the model's properties, whether a value or the list.
    for (const properties of [
      { type: 'setProperty', target: model, expected: 'm1', index: 0, value: 'new' },
      { type: 'addProperty', target: model, expected: 'm1', key: '', value: '' },
    ] as const satisfies readonly Operation[]) {
      const after = new OwnVersions();
      after.record(properties, [{ target: model, version: 'm2' }]);
      expect(after.rebase(appearance('m1'))).toEqual(appearance('m2'));
    }
    // The ARM settings and the defaults are different features of the model.
    const arm: Operation = {
      type: 'setArmSettings',
      settings: {
        useNestedConnections: true,
        createRelationWhenAddingNewElement: true,
        createRelationWhenAddingModelTreeElement: true,
        createRelationWhenMovingElement: true,
        newRelationsTypes: [],
        newReverseRelationsTypes: [],
        hiddenRelationsTypes: [],
      },
      expected: 'm1',
    };
    expect(own.rebase(arm)).toEqual({ ...arm, expected: 'm2' });
    // And the reverse: the defaults after an own change of the ARM settings are moved on.
    const settings = new OwnVersions();
    settings.record(arm, [{ target: model, version: 'm2' }]);
    expect(settings.rebase(appearance('m1'))).toEqual(appearance('m2'));
  });

  it('finds and replaces the versions in the lists of the operations that carry several', () => {
    const lists: Operation = {
      type: 'setPropertyLists',
      lists: [
        { target: actor, properties: [{ key: 'a', value: 'old' }], expected: 'v1' },
        { target: role, properties: [], expected: 'r1' },
      ],
    };
    expect(expectations(lists)).toEqual([
      { target: actor, expected: 'v1', type: 'setPropertyLists' },
      { target: role, expected: 'r1', type: 'setPropertyLists' },
    ]);
    // After an own rename the lists are as read; after an own value they would put the old back.
    const own = new OwnVersions();
    own.record(rename('v1'), [{ target: actor, version: 'v2' }]);
    own.record({ type: 'setProperty', target: role, expected: 'r1', index: 0, value: 'new' }, [
      { target: role, version: 'r2' },
    ]);
    expect(expectations(own.rebase(lists)).map((each) => each.expected)).toEqual(['v2', 'r1']);
    // An own change of the lists is followed by a rename, and not by a property at a place.
    const after = new OwnVersions();
    after.record(lists, [
      { target: actor, version: 'v2' },
      { target: role, version: 'r2' },
    ]);
    expect(after.rebase(rename('v1'))).toEqual(rename('v2'));
    const setValue: Operation = {
      type: 'setProperty',
      target: role,
      expected: 'r1',
      index: 0,
      value: 'new',
    };
    expect(after.rebase(setValue)).toEqual(setValue);

    const profile: Operation = {
      type: 'createProfile',
      id: 'id-profile',
      name: 'Specialization',
      conceptType: 'BusinessActor',
      concepts: [
        { id: 'a', expected: 'v1' },
        { id: 'r', expected: 'r1' },
      ],
    };
    expect(expectations(profile)).toEqual([
      { target: actor, expected: 'v1', type: 'createProfile' },
      { target: role, expected: 'r1', type: 'createProfile' },
    ]);
    expect(expectations(own.rebase(profile)).map((each) => each.expected)).toEqual(['v2', 'r2']);
    const without: Operation = {
      type: 'createProfile',
      id: 'id-profile',
      name: 'Specialization',
      conceptType: 'BusinessActor',
    };
    expect(expectations(without)).toEqual([]);
    expect(own.rebase(without)).toEqual(without);
  });

  it('finds no version of an object in an operation that expects none', () => {
    // The version that a replaceModel expects is of the whole content, not of an object.
    const replace: Operation = {
      type: 'replaceModel',
      expected: 'content',
      model: { eClass: 'ArchimateModel' },
      images: { add: [], remove: [] },
    };
    expect(expectations(replace)).toEqual([]);
    const own = new OwnVersions();
    own.record({ type: 'setPurpose', purpose: 'p', expected: 'content' }, [
      { target: { kind: 'model' }, version: 'm2' },
    ]);
    expect(own.rebase(replace)).toEqual(replace);
    // An operation type that this table does not know, as from a newer contract, is left alone.
    const unknown = { type: 'somethingNew', expected: 'v1' } as unknown as Operation;
    expect(expectations(unknown)).toEqual([]);
    expect(own.rebase(unknown)).toEqual(unknown);
  });

  describe('an own edit that changes objects without expecting their versions (#365)', () => {
    const model = { kind: 'model' } as const;
    const connection = { kind: 'component', id: 'c' } as const;
    const at = (expected: string) => ({ target: actor, expected });
    /** The answer: the object went from the version of the earlier read to a new one. */
    const answered = [{ target: actor, version: 'v2', previous: 'v1' }];

    /** The edits of the actor that the panel builds on the earlier read, at version v1. */
    const edits = {
      rename: rename('v1'),
      setSpecialization: { type: 'setSpecialization', ...at('v1'), profile: 'p' },
      setValue: { type: 'setProperty', ...at('v1'), index: 0, value: 'new' },
      removeProperty: { type: 'removeProperty', ...at('v1'), index: 0 },
      addPropertyAtEnd: { type: 'addProperty', ...at('v1'), key: '', value: '' },
      setProperties: { type: 'setProperties', ...at('v1'), properties: [{ key: 'a', value: 'b' }] },
    } as const satisfies Record<string, Operation>;
    type Edit = keyof typeof edits;
    const byPlace: readonly Edit[] = ['setValue', 'removeProperty', 'setProperties'];

    /** Per own operation, the edits after it that keep their version and meet the conflict. */
    const cases: readonly { name: string; own: Operation; kept: readonly Edit[] }[] = [
      // Renamed keys stay in their places: only a whole list built from the read would put the
      // old keys back.
      {
        name: 'changePropertyKeys that renames',
        own: { type: 'changePropertyKeys', renames: [{ key: 'a', newKey: 'b' }], deletes: [] },
        kept: ['setProperties'],
      },
      // A deleted key takes properties away: a place may name another property now.
      {
        name: 'changePropertyKeys that deletes',
        own: { type: 'changePropertyKeys', renames: [], deletes: ['a'] },
        kept: byPlace,
      },
      // An import may change anything of the objects it updates.
      {
        name: 'importModel',
        own: { type: 'importModel', file: '', update: true, updateAll: true },
        kept: byPlace,
      },
      { name: 'importCsv', own: { type: 'importCsv', elements: '' }, kept: byPlace },
      // A deleted specialization leaves the concepts that had it: their specialization, a field.
      {
        name: 'deleteProfile',
        own: { type: 'deleteProfile', target: { kind: 'profile', id: 'p' }, expected: 'p1' },
        kept: [],
      },
    ];

    it.each(cases.flatMap((each) => Object.keys(edits).map((edit) => ({ ...each, edit }))))(
      'after an own $name, a $edit built on the earlier read',
      ({ own, kept, edit }) => {
        const versions = new OwnVersions();
        versions.record(own, answered);
        const operation = edits[edit as Edit];
        expect(versions.rebase(operation)).toEqual({
          ...operation,
          expected: kept.includes(edit as Edit) ? 'v1' : 'v2',
        });
        // A version that someone else made, and another object, stay as they are.
        expect(versions.rebase({ ...operation, expected: 'theirs' } as Operation)).toMatchObject({
          expected: 'theirs',
        });
        expect(versions.rebase(rename('r1', role))).toEqual(rename('r1', role));
      },
    );

    it('follows the connections that an own turn or reconnect takes along', () => {
      const relationship = { kind: 'concept', id: 'rel' } as const;
      const bendpoints = (expected: string): Operation => ({
        type: 'setBendpoints',
        changes: [{ target: connection, expected, bendpoints: [] }],
      });
      const owns: readonly Operation[] = [
        { type: 'invertRelationships', targets: [{ target: relationship, expected: 'rel1' }] },
        {
          type: 'reconnect',
          target: { kind: 'component', id: 'other' },
          expected: 'o1',
          end: 'source',
          component: 'x',
        },
      ];
      for (const own of owns) {
        const versions = new OwnVersions();
        versions.record(own, [
          { target: { kind: 'component', id: 'other' }, version: 'o2' },
          { target: relationship, version: 'rel2', previous: 'rel1' },
          { target: connection, version: 'c2', previous: 'c1' },
        ]);
        const renamed = (expected: string): Operation => ({
          type: 'rename',
          target: relationship,
          name: 'x',
          expected,
        });
        expect(versions.rebase(bendpoints('c1'))).toEqual(bendpoints('c2'));
        expect(versions.rebase(renamed('rel1'))).toEqual(renamed('rel2'));
      }
    });

    it("keeps an import's change of the model's settings from an edit of them built on the read", () => {
      const settings = {
        useNestedConnections: true,
        createRelationWhenAddingNewElement: true,
        createRelationWhenAddingModelTreeElement: true,
        createRelationWhenMovingElement: true,
        newRelationsTypes: [],
        newReverseRelationsTypes: [],
        hiddenRelationsTypes: [],
      };
      const arm: Operation = { type: 'setArmSettings', settings, expected: 'm1' };
      const purpose: Operation = { type: 'setPurpose', purpose: 'p', expected: 'm1' };
      const versions = new OwnVersions();
      versions.record({ type: 'importModel', file: '', update: true, updateAll: true }, [
        { target: model, version: 'm2', previous: 'm1' },
      ]);
      expect(versions.rebase(arm)).toEqual(arm);
      expect(versions.rebase(purpose)).toEqual({ ...purpose, expected: 'm2' });
    });

    it('records nothing of an answer for an operation that changes no object that exists', () => {
      // Were an answer to give an earlier version for such an operation, the table decides: the
      // operation makes new objects only, and nothing is followed.
      const versions = new OwnVersions();
      versions.record(
        { type: 'createElement', folder: 'f', elementType: 'BusinessActor', id: 'new' },
        [...answered, { target: { kind: 'concept', id: 'new' }, version: 'n1' }],
      );
      expect(versions.rebase(rename('v1'))).toEqual(rename('v1'));
    });

    it('follows an object that a compound both expects and changes without expecting it', () => {
      // The rename expects v1; the change of keys changes the actor again, and the answer gives
      // the actor without an earlier version: followed from v1 with both changes.
      const versions = new OwnVersions();
      versions.record(
        {
          type: 'compound',
          operations: [
            rename('v1') as Extract<Operation, { type: 'rename' }>,
            { type: 'changePropertyKeys', renames: [{ key: 'a', newKey: 'b' }], deletes: [] },
          ],
        },
        [
          { target: actor, version: 'v3' },
          { target: role, version: 'r2', previous: 'r1' },
        ],
      );
      expect(versions.rebase(rename('v1'))).toEqual(rename('v3'));
      expect(versions.rebase(edits.setProperties)).toEqual(edits.setProperties);
      expect(versions.rebase(rename('r1', role))).toEqual(rename('r2', role));
    });

    it('forgets what an undo of such an edit changed', () => {
      const versions = new OwnVersions();
      versions.record({ type: 'importCsv', elements: '' }, answered);
      // The undo, a replaceModel, gives the actor back at v1.
      versions.forget([{ target: actor }]);
      expect(versions.rebase(rename('v1'))).toEqual(rename('v1'));
    });
  });
});
