// The versions of this client's own edits (editing/ownVersions.ts): an edit that expects a version
// that the client's own edit replaced expects the version after it; an undo or redo makes the
// object's own changes forgotten.

import type { Operation } from '@webarchi/app-api-client';
import { describe, expect, it } from 'vitest';

import { expectations, OwnVersions } from '../src/editing/ownVersions.ts';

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

  it('finds and replaces the versions of every kind of operation', () => {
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
});
