// The versions of this client's own edits (own-versions.ts): an edit that expects a version
// that the client's own edit replaced expects the version after it, also of an object that the
// own edit changed without expecting its version (issue #365); an undo or redo makes the own changes
// of a concept forgotten, and those of what a view shows are followed (issue #566), until a read
// shows that an object has a version again that they led on from.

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

  it('forgets the changes of a concept that an undo or redo changed', () => {
    const own = new OwnVersions();
    own.record(rename('v1'), [{ target: actor, version: 'v2' }]);
    own.followStep(rename('v2'), [{ target: actor, version: 'v1' }]);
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

  describe('an edit on what a read without an answer left as it was before an own edit (#596)', () => {
    const figure = { kind: 'component', id: 'c' } as const;
    const folder = { kind: 'folder', id: 'f' } as const;
    const at = { target: actor, expected: 'v1' } as const;
    /** Each text, by what sets it. */
    const TEXTS: Record<string, (text: string) => Operation> = {
      name: (name) => ({ type: 'rename', ...at, name }),
      documentation: (documentation) => ({ type: 'setDocumentation', ...at, documentation }),
      content: (content) => ({ type: 'setContent', target: figure, content, expected: 'v1' }),
      purpose: (purpose) => ({ type: 'setPurpose', purpose, expected: 'v1' }),
      strength: (strength) => ({ type: 'setStrength', target: actor, strength, expected: 'v1' }),
      'label expression': (expression) => ({
        type: 'setLabelExpression',
        target: folder,
        expression,
        expected: 'v1',
      }),
      "property's name": (key) => ({ type: 'setProperty', ...at, index: 0, key }),
      "property's value": (value) => ({ type: 'setProperty', ...at, index: 0, value }),
    };
    const formats = (of: Extract<Operation, { type: 'setFormat' }>['formats']): Operation => ({
      type: 'setFormat',
      target: figure,
      formats: of,
      expected: 'v1',
    });
    /** The versions after an own edit, which a read without an answer followed. */
    const after = (edit: Operation, unanswered = true) => {
      const own = new OwnVersions();
      own.record(
        edit,
        expectations(edit).map(({ target }) => ({ target, version: 'v2' })),
      );
      if (unanswered) {
        own.unanswered();
      }
      return own;
    };
    const expectedBy = (operation: Operation) => expectations(operation)[0]?.expected;

    it.each(Object.entries(TEXTS))('keeps the version of another %s', (_name, text) => {
      const own = after(text('One'));
      const [two, more] = [text('Two'), text('One, two')];
      expect(own.rebase(two)).toEqual(two);
      expect(own.isBehind(own.rebase(two))).toBe(true);
      // Typed on another text than the one that was stored, as one that was refused.
      expect(own.rebase(two, 'Zero')).toEqual(two);
      // Typed on the text of the own edit, or the same text again.
      expect(expectedBy(own.rebase(more, 'One'))).toBe('v2');
      expect(own.isBehind(own.rebase(more, 'One'))).toBe(false);
      expect(expectedBy(own.rebase(text('One')))).toBe('v2');
      // Without such a read, it is moved on, as for the length of one read.
      expect(expectedBy(after(text('One'), false).rebase(two))).toBe('v2');
    });

    it('moves on an edit of another value, and of one choice', () => {
      const own = after(TEXTS.documentation?.('One') ?? rename('v1'));
      expect(own.rebase(rename('v1'))).toEqual(rename('v2'));
      const value = after({ type: 'setProperty', ...at, index: 0, value: 'One' });
      const key: Operation = { type: 'setProperty', ...at, index: 0, key: 'Two' };
      const next: Operation = { type: 'setProperty', ...at, index: 1, value: 'Two' };
      expect(expectedBy(value.rebase(key))).toBe('v2');
      expect(expectedBy(value.rebase(next))).toBe('v2');
      const colour = after(formats({ fillColor: '#ffffff', fontColor: '#000000' }));
      expect(expectedBy(colour.rebase(formats({ fillColor: '#eeeeee' })))).toBe('v2');
      expect(expectedBy(colour.rebase(formats({ fontColor: '#eeeeee' })))).toBe('v2');
      const directed = (to: boolean): Operation => ({
        type: 'setDirected',
        target: actor,
        directed: to,
        expected: 'v1',
      });
      expect(expectedBy(after(directed(true)).rebase(directed(false)))).toBe('v2');
    });

    it('keeps the version of a format that holds several choices', () => {
      const line = after(formats({ connectionStyle: 2 }));
      expect(expectedBy(line.rebase(formats({ connectionStyle: 1 })))).toBe('v1');
      expect(expectedBy(line.rebase(formats({ lineWidth: 2 })))).toBe('v2');
      const colour = after(formats({ fontColor: '#ff0000' }));
      expect(expectedBy(colour.rebase(formats({ font: null, fontColor: null })))).toBe('v1');
      const font = after(formats({ font: '1|Arial|9.0|0|' }));
      expect(expectedBy(font.rebase(formats({ font: '1|Arial|9.0|1|' })))).toBe('v1');
      const legend = (rowsPerColumn: number) => ({
        elements: true,
        relations: true,
        specializationElements: true,
        specializationRelations: true,
        rowsPerColumn,
        widthOffset: 0,
        colorScheme: 1,
        sortMethod: 1,
      });
      const own = after(formats({ legend: legend(10) }));
      expect(expectedBy(own.rebase(formats({ legend: legend(12) })))).toBe('v1');
      // Built on the options of the own edit, whichever object holds them.
      expect(expectedBy(own.rebase(formats({ legend: legend(12) }), legend(10)))).toBe('v2');
    });

    it('goes by the last of several own edits, and by the reads since each', () => {
      const text = TEXTS.documentation ?? (() => rename('v1'));
      const own = after(text('One'));
      own.record(
        { type: 'setDocumentation', target: actor, documentation: 'Two', expected: 'v2' },
        [{ target: actor, version: 'v3' }],
      );
      expect(expectedBy(own.rebase(text('Three'), 'One'))).toBe('v1');
      expect(expectedBy(own.rebase(text('Three'), 'Two'))).toBe('v3');
      // What the second one replaced shows only once a read was answered after the first.
      expect(expectedBy(own.rebase(rename('v2')))).toBe('v3');
    });

    it('keeps the version of a text after an own edit that does not tell what it set', () => {
      const own = new OwnVersions();
      own.record({ type: 'changePropertyKeys', renames: [], deletes: [] }, []);
      own.record(TEXTS.documentation?.('One') ?? rename('v1'), [{ target: actor, version: 'v2' }]);
      own.record(
        { type: 'changePropertyKeys', renames: [{ key: 'a', newKey: 'b' }], deletes: [] },
        [{ target: actor, previous: 'v2', version: 'v3' }],
      );
      own.unanswered();
      const key: Operation = { type: 'setProperty', ...at, index: 0, key: 'c' };
      expect(own.rebase(key)).toEqual(key);
      expect(expectedBy(own.rebase(TEXTS.documentation?.('Two') ?? key, 'One'))).toBe('v1');
      const sort: Operation = { type: 'sortProperties', ...at };
      expect(expectedBy(own.rebase(sort))).toBe('v3');
    });

    it('follows what an undo of an edit in a view left', () => {
      const own = after(formats({ connectionStyle: 2 }), false);
      const undone = {
        type: 'setFormat',
        target: figure,
        formats: { connectionStyle: 0 },
      } as const;
      own.followStep({ ...undone, expected: 'v2' }, [{ target: figure, version: 'v3' }]);
      own.unanswered();
      expect(expectedBy(own.rebase(formats({ connectionStyle: 1 })))).toBe('v1');
      expect(expectedBy(own.rebase(formats({ connectionStyle: 1 }), 0))).toBe('v3');
    });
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

    /**
     * The edits of a component of a view that are built on the scene that the view shows: those
     * of a drag, of Order ▸ (`reorderComponents`), and a reconnect.
     */
    const gestures = (target: { kind: 'component'; id: string }, expected: string) =>
      ({
        setBounds: {
          type: 'setBounds',
          changes: [{ target, expected, bounds: { x: 10, y: 10, width: 120, height: 55 } }],
        },
        reparentComponents: {
          type: 'reparentComponents',
          moves: [
            {
              target,
              expected,
              container: { kind: 'view', id: 'v' },
              bounds: { x: 10, y: 10, width: 120, height: 55 },
            },
          ],
        },
        reorderComponents: {
          type: 'reorderComponents',
          changes: [{ target, expected, position: 0 }],
        },
        setBendpoints: {
          type: 'setBendpoints',
          changes: [
            { target, expected, bendpoints: [{ startX: 20, startY: 0, endX: -20, endY: 0 }] },
          ],
        },
        reconnect: { type: 'reconnect', target, expected, end: 'source', component: 'x' },
      }) as const satisfies Record<string, Operation>;
    /** Edits of a component that depend on nothing that the view shows of it. */
    const unrelated = (target: { kind: 'component'; id: string }, expected: string) =>
      ({
        setFormat: { type: 'setFormat', target, formats: { lineWidth: 2 }, expected },
        rename: { type: 'rename', target, name: 'x', expected },
      }) as const satisfies Record<string, Operation>;

    it('follows the connections that an own turn or reconnect takes along, and keeps a gesture on the scene before it', () => {
      const relationship = { kind: 'concept', id: 'rel' } as const;
      const reconnected = { kind: 'component', id: 'other' } as const;
      const reconnect: Operation = {
        type: 'reconnect',
        target: reconnected,
        expected: 'o1',
        end: 'source',
        component: 'x',
      };
      const owns: readonly Operation[] = [
        { type: 'invertRelationships', targets: [{ target: relationship, expected: 'rel1' }] },
        reconnect,
      ];
      for (const own of owns) {
        const versions = new OwnVersions();
        versions.record(own, [
          { target: reconnected, version: 'o2' },
          { target: relationship, version: 'rel2', previous: 'rel1' },
          { target: connection, version: 'c2', previous: 'c1' },
        ]);
        // Recorded without `shown`, as in another view than the one that made it, or for a gesture
        // that waited behind it (#448): such a view shows the turn or the reconnect only after it
        // reads the view again, so bendpoints as offsets from the ends before it, or an end named
        // by its side before a turn, would be stored against the ends after it. They keep their
        // version and meet the conflict.
        for (const gesture of Object.values(gestures(connection, 'c1'))) {
          expect(versions.rebase(gesture), `${own.type}, ${gesture.type}`).toEqual(gesture);
        }
        // What depends on nothing that the view shows is moved on.
        for (const edit of Object.values(unrelated(connection, 'c1'))) {
          expect(versions.rebase(edit), `${own.type}, ${edit.type}`).toEqual({
            ...edit,
            expected: 'c2',
          });
        }
        const renamed = (expected: string): Operation => ({
          type: 'rename',
          target: relationship,
          name: 'x',
          expected,
        });
        expect(versions.rebase(renamed('rel1'))).toEqual(renamed('rel2'));
      }
      // The reconnected connection itself, recorded without `shown`: such a view shows its new end
      // only after the read too.
      const versions = new OwnVersions();
      versions.record(reconnect, [{ target: reconnected, version: 'o2' }]);
      for (const gesture of Object.values(gestures(reconnected, 'o1'))) {
        expect(versions.rebase(gesture), gesture.type).toEqual(gesture);
      }
      for (const edit of Object.values(unrelated(reconnected, 'o1'))) {
        expect(versions.rebase(edit), edit.type).toEqual({ ...edit, expected: 'o2' });
      }
    });

    it('moves a gesture on over the ends of the connections that the view of an own turn or reconnect shows at once (#448)', () => {
      const relationship = { kind: 'concept', id: 'rel' } as const;
      const elsewhere = { kind: 'component', id: 'elsewhere' } as const;
      const reconnect: Operation = {
        type: 'reconnect',
        target: connection,
        expected: 'c1',
        end: 'source',
        component: 'x',
      };
      const turn: Operation = {
        type: 'invertRelationships',
        targets: [{ target: relationship, expected: 'rel1' }],
      };
      for (const own of [reconnect, turn]) {
        const versions = new OwnVersions();
        // The view that made the edit shows `connection` with its new ends; `elsewhere` is in
        // another view, which shows its new ends only after its read.
        versions.record(
          own,
          [
            own === reconnect
              ? { target: connection, version: 'c2' }
              : { target: connection, version: 'c2', previous: 'c1' },
            { target: relationship, version: 'rel2', previous: 'rel1' },
            { target: elsewhere, version: 'e2', previous: 'e1' },
          ],
          [connection.id],
        );
        for (const [name, gesture] of Object.entries(gestures(connection, 'c1'))) {
          expect(versions.rebase(gesture), `${own.type}, ${name}`).toEqual(
            gestures(connection, 'c2')[name as keyof ReturnType<typeof gestures>],
          );
        }
        for (const gesture of Object.values(gestures(elsewhere, 'e1'))) {
          expect(versions.rebase(gesture), `${own.type}, ${gesture.type} elsewhere`).toEqual(
            gesture,
          );
        }
      }
    });

    it('keeps a gesture on the scene before an own import, and moves on what depends on nothing', () => {
      const component = { kind: 'component', id: 'k' } as const;
      for (const own of [
        { type: 'importModel', file: '', update: true, updateAll: false },
        { type: 'importCsv', elements: '' },
      ] as const satisfies readonly Operation[]) {
        const versions = new OwnVersions();
        versions.record(own, [{ target: component, version: 'k1', previous: 'k0' }]);
        for (const gesture of Object.values(gestures(component, 'k0'))) {
          expect(versions.rebase(gesture), `${own.type}, ${gesture.type}`).toEqual(gesture);
        }
        for (const edit of Object.values(unrelated(component, 'k0'))) {
          expect(versions.rebase(edit), `${own.type}, ${edit.type}`).toEqual({
            ...edit,
            expected: 'k1',
          });
        }
      }
    });

    it('moves a gesture on over an own edit of these types, as the table decides by type', () => {
      // The view shows every own edit of these types at once (#448): a drag (a move, a resize, a
      // nesting, a bendpoint dragged), Order ▸ (`reorderComponents`), Align, Match Width, Height,
      // and Size, Default Size, Reset Image Aspect Ratio, Delete from View (keep children), and
      // Delete Bendpoints. So a gesture after it is built on what it left.
      const component = { kind: 'component', id: 'k' } as const;
      const before = gestures(component, 'k0');
      const after = gestures(component, 'k1');
      const ofTheScene = [
        'setBounds',
        'reparentComponents',
        'reorderComponents',
        'setBendpoints',
      ] as const;
      for (const own of ofTheScene) {
        for (const next of Object.keys(before) as (keyof typeof before)[]) {
          const versions = new OwnVersions();
          versions.record(before[own], [{ target: component, version: 'k1' }]);
          expect(versions.rebase(before[next]), `${own}, then ${next}`).toEqual(after[next]);
        }
      }
      // And over an own change of the format, which no gesture carries.
      const versions = new OwnVersions();
      versions.record(unrelated(component, 'k0').setFormat, [{ target: component, version: 'k1' }]);
      for (const next of Object.keys(before) as (keyof typeof before)[]) {
        expect(versions.rebase(before[next]), next).toEqual(after[next]);
      }
    });

    it('follows an answered object only from the version that the own edits led to', () => {
      // The actor renamed by this client (v0 to v1), then changed by someone else (v1 to vX), then
      // changed by an own change of keys (vX to v2). An edit built on v0 goes no further than v1
      // and meets the other change; one built on vX goes on to v2.
      const versions = new OwnVersions();
      versions.record(rename('v0'), [{ target: actor, version: 'v1' }]);
      versions.record(
        { type: 'changePropertyKeys', renames: [{ key: 'a', newKey: 'b' }], deletes: [] },
        [{ target: actor, version: 'v2', previous: 'vX' }],
      );
      expect(versions.rebase(rename('v0'))).toEqual(rename('v1'));
      expect(versions.rebase(rename('vX'))).toEqual(rename('v2'));
      // From v1, the own change of keys follows on: the rename's version leads to v2.
      const own = new OwnVersions();
      own.record(rename('v0'), [{ target: actor, version: 'v1' }]);
      own.record(
        { type: 'changePropertyKeys', renames: [{ key: 'a', newKey: 'b' }], deletes: [] },
        [{ target: actor, version: 'v2', previous: 'v1' }],
      );
      expect(own.rebase(rename('v0'))).toEqual(rename('v2'));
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
      const appearance: Operation = {
        type: 'setAppearanceDefaults',
        defaults: {
          fillColours: { BusinessActor: '#ff0000' },
          figures: {},
          elementLineColour: null,
          connectionLineColour: null,
          deriveElementLineColours: true,
        },
        expected: 'm1',
      };
      const purpose: Operation = { type: 'setPurpose', purpose: 'p', expected: 'm1' };
      const versions = new OwnVersions();
      versions.record({ type: 'importModel', file: '', update: true, updateAll: true }, [
        { target: model, version: 'm2', previous: 'm1' },
      ]);
      // Each set as a whole built from the read, they would put back what the import copied.
      expect(versions.rebase(arm)).toEqual(arm);
      expect(versions.rebase(appearance)).toEqual(appearance);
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
      const undo = {
        type: 'replaceModel',
        model: { eClass: 'ArchimateModel' },
        expected: '',
      } as Extract<Operation, { type: 'replaceModel' }>;
      versions.followStep(undo, [{ target: actor, version: 'v1', previous: 'v2' }]);
      expect(versions.rebase(rename('v1'))).toEqual(rename('v1'));
      // Of a component too, which another step would be followed of.
      const component = { kind: 'component', id: 'k' } as const;
      versions.record({ type: 'importModel', file: '', update: true, updateAll: true }, [
        { target: component, version: 'k2', previous: 'k1' },
      ]);
      versions.followStep(undo, [{ target: component, version: 'k1', previous: 'k2' }]);
      const moved = gestures(component, 'k2').setBounds;
      expect(versions.rebase(moved)).toEqual(moved);
    });

    describe('an undo or redo of an edit of a view (#566)', () => {
      const other = { kind: 'component', id: 'other' } as const;
      const view = { kind: 'view', id: 'v' } as const;
      type Follow = Parameters<OwnVersions['followStep']>;
      /** The versions after an own drag of the connection from c1 to c2, and its undo to c1. */
      const undone = (...[sent, answered, shown]: Follow) => {
        const versions = new OwnVersions();
        versions.record(gestures(connection, 'c1').setBounds, [
          { target: connection, version: 'c2' },
        ]);
        versions.followStep(sent, answered, shown);
        return versions;
      };
      const undo = gestures(connection, 'c2').setBounds;
      const back = [{ target: connection, version: 'c1' }];

      it('moves a gesture on that is built on what the view shows of it', () => {
        const versions = undone(undo, back, [connection.id]);
        for (const [name, gesture] of Object.entries(gestures(connection, 'c2'))) {
          expect(versions.rebase(gesture), name).toEqual(
            gestures(connection, 'c1')[name as keyof ReturnType<typeof gestures>],
          );
        }
        // One built on the read from before the edit is right again as it is.
        const drag = gestures(connection, 'c1').setBounds;
        expect(versions.rebase(drag)).toEqual(drag);
        // After a redo, both lead on to the version that the redo gives back.
        versions.followStep(drag, [{ target: connection, version: 'c2' }], [connection.id]);
        expect(versions.rebase(drag)).toEqual(gestures(connection, 'c2').setBounds);
        expect(versions.rebase(undo)).toEqual(undo);
      });

      it('keeps a gesture on what no view shows of it, and moves on what depends on nothing', () => {
        const versions = undone(undo, back, []);
        for (const gesture of Object.values(gestures(connection, 'c2'))) {
          expect(versions.rebase(gesture), gesture.type).toEqual(gesture);
        }
        for (const edit of Object.values(unrelated(connection, 'c2'))) {
          expect(versions.rebase(edit), edit.type).toEqual({ ...edit, expected: 'c1' });
        }
      });

      it.each([
        ['setBounds', gestures(connection, 'c2').setBounds],
        ['reparentComponents', gestures(connection, 'c2').reparentComponents],
        ['setBendpoints', gestures(connection, 'c2').setBendpoints],
        [
          'setConnectionEnds',
          {
            type: 'setConnectionEnds',
            relationships: [],
            connections: [
              {
                target: connection,
                expected: 'c2',
                ends: { source: 'x', target: 'y' },
                bendpoints: [],
              },
            ],
            restore: true,
          },
        ],
      ] as const satisfies readonly (readonly [string, Operation])[])(
        'of %s keeps a gesture on what no view shows of it, and moves it on where a view does',
        (_type, step) => {
          const bend = gestures(connection, 'c2').setBendpoints;
          expect(undone(step, back).rebase(bend)).toEqual(bend);
          expect(undone(step, back, [connection.id]).rebase(bend)).toEqual(
            gestures(connection, 'c1').setBendpoints,
          );
        },
      );

      it('moves a drag on over an order that it took back, on which only the gestures on all children depend', () => {
        const versions = undone(gestures(connection, 'c2').reorderComponents, back, []);
        expect(versions.rebase(undo)).toEqual(gestures(connection, 'c1').setBounds);
      });

      it('moves a gesture on over a format that it took back, which no scene has to show', () => {
        const versions = undone(unrelated(connection, 'c2').setFormat, back);
        expect(versions.rebase(undo)).toEqual(gestures(connection, 'c1').setBounds);
      });

      it('keeps an edit by the place of a property from the list that it put back', () => {
        const versions = undone(
          {
            type: 'addProperty',
            target: connection,
            expected: 'c2',
            key: 'a',
            value: 'b',
            index: 0,
          },
          back,
        );
        const byIndex: Operation = {
          type: 'setProperty',
          target: connection,
          expected: 'c2',
          index: 0,
          value: 'x',
        };
        expect(versions.rebase(byIndex)).toEqual(byIndex);
      });

      it('follows the connections of a turned relationship, those that the view shows as turned', () => {
        const turn: Operation = {
          type: 'invertRelationships',
          targets: [{ target: { kind: 'concept', id: 'rel' }, expected: 'rel2' }],
        };
        const versions = undone(
          turn,
          [
            { target: { kind: 'concept', id: 'rel' }, version: 'rel1' },
            { target: connection, version: 'c1', previous: 'c2' },
            { target: other, version: 'o1', previous: 'o2' },
          ],
          [connection.id],
        );
        const bent = gestures(connection, 'c2').setBendpoints;
        expect(versions.rebase(bent)).toEqual(gestures(connection, 'c1').setBendpoints);
        const elsewhere = gestures(other, 'o2').setBendpoints;
        expect(versions.rebase(elsewhere)).toEqual(elsewhere);
      });

      it("follows the view's own version, and what leads to an object that it brings back", () => {
        const router = (expected: string): Operation => ({
          type: 'setConnectionRouter',
          target: view,
          connectionRouterType: 2,
          expected,
        });
        const versions = undone(router('w2'), [{ target: view, version: 'w1' }]);
        expect(versions.rebase(router('w2'))).toEqual(router('w1'));
        // The component was dragged, deleted, and brought back with the version of its drag.
        versions.followStep(
          { type: 'restore', targets: [connection], objects: [], targetPositions: {} },
          [{ target: connection, version: 'c2' }],
          [connection.id],
        );
        expect(versions.rebase(gestures(connection, 'c1').setBounds)).toEqual(undo);
      });

      it('leads on no more from a version that a newer read shows, which the object got again', () => {
        let event = 0;
        const versions = new OwnVersions(() => (event += 1));
        const drag = gestures(connection, 'c1').setBounds;
        const other = gestures(connection, 'c2').setBounds;
        versions.record(drag, [{ target: connection, version: 'c2' }]);
        const during = (event += 1);
        versions.followStep(other, back, [connection.id]);
        // A read from before the undo was stored still shows c2: a gesture on it is moved on.
        versions.seen(connection, 'c2', during);
        expect(versions.rebase(other)).toEqual(drag);
        // Another version, or that of another object, says nothing of it.
        versions.seen(connection, 'c1', (event += 1));
        versions.seen({ kind: 'component', id: 'another' }, 'c2', (event += 1));
        expect(versions.rebase(other)).toEqual(drag);
        // Someone else dragged it to the same place.
        versions.seen(connection, 'c2', (event += 1));
        expect(versions.rebase(other)).toEqual(other);
      });

      it('leads on from a version that own edits left again since the read that shows it began', () => {
        let event = 0;
        const versions = new OwnVersions(() => (event += 1));
        versions.record(gestures(connection, 'c0').setBounds, [
          { target: connection, version: 'c1' },
        ]);
        const between = (event += 1);
        // It lengthens what led to c1, so a read from before it says nothing of c0 either.
        versions.record(gestures(connection, 'c1').setBounds, [
          { target: connection, version: 'c2' },
        ]);
        versions.seen(connection, 'c0', between);
        expect(versions.rebase(gestures(connection, 'c0').setBounds)).toEqual(undo);
      });

      it('forgets what it names when its answer was lost', () => {
        const versions = new OwnVersions();
        const drag = gestures(connection, 'c1').setBounds;
        versions.record(drag, [{ target: connection, version: 'c2' }]);
        versions.forgetNamed(undo);
        // It was stored: the read after it has c1 again, which is not led on to c2.
        expect(versions.rebase(drag)).toEqual(drag);
      });
    });
  });
});
