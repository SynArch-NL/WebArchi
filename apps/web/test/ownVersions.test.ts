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
});
