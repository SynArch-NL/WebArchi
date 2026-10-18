// WebArchi's tests of withNewIds, the port of UUIDFactory.generateNewIDs; Archi has no tests of it.

import { describe, expect, it } from 'vitest';

import {
  checkModel,
  createModel,
  createObject,
  visitModel,
  withNewIds,
  type ArchimateModel,
} from '../src/index.ts';

function sequence(prefix: string): () => string {
  let count = 0;
  return () => `${prefix}${String(++count)}`;
}

function model(): ArchimateModel {
  const base = createModel('M', { newId: sequence('f') });
  const actor = createObject('BusinessActor', { id: 'a', name: 'A', profiles: ['p'] });
  const role = createObject('BusinessRole', { id: 'b', name: 'B' });
  const assignment = createObject('AssignmentRelationship', { id: 'r', source: 'a', target: 'b' });
  const connection = createObject('DiagramModelArchimateConnection', {
    id: 'c',
    source: 'oa',
    target: 'ob',
    archimateRelationship: 'r',
  });
  const view = createObject('ArchimateDiagramModel', {
    id: 'v',
    name: 'View',
    children: [
      createObject('DiagramModelArchimateObject', {
        id: 'oa',
        archimateElement: 'a',
        sourceConnections: [connection],
        bounds: createObject('Bounds', { x: 0, y: 0, width: 120, height: 55 }),
      }),
      createObject('DiagramModelArchimateObject', {
        id: 'ob',
        archimateElement: 'b',
        targetConnections: ['c'],
        bounds: createObject('Bounds', { x: 200, y: 0, width: 120, height: 55 }),
      }),
      createObject('DiagramModelReference', {
        id: 'ref',
        referencedModel: 'v',
        bounds: createObject('Bounds', { x: 0, y: 100, width: 120, height: 55 }),
      }),
    ],
  });
  return {
    ...base,
    id: 'm',
    profiles: [createObject('Profile', { id: 'p', name: 'P', conceptType: 'BusinessActor' })],
    folders: base.folders.map((folder) => {
      switch (folder.type) {
        case 'business':
          return { ...folder, elements: [actor, role] };
        case 'relations':
          return { ...folder, elements: [assignment] };
        case 'diagrams':
          return { ...folder, elements: [view] };
        default:
          return folder;
      }
    }),
  };
}

function idsOf(target: ArchimateModel): string[] {
  const ids: string[] = [];
  visitModel(target, (object) => {
    const { id } = object as { readonly id?: unknown };
    if (typeof id === 'string') {
      ids.push(id);
    }
  });
  return ids;
}

describe('withNewIds', () => {
  it('gives every object a new ID in the order of eAllContents, and every reference follows', () => {
    const original = model();
    expect(checkModel(original)).toEqual([]);
    const renewed = withNewIds(original, sequence('n'));
    const before = idsOf(original);
    const after = idsOf(renewed);
    expect(after).toEqual(before.map((_, index) => `n${String(index + 1)}`));
    expect(checkModel(renewed)).toEqual([]);
    const renamed = new Map(before.map((id, index) => [id, after[index]]));
    const fields = (target: ArchimateModel, id: string) => {
      let found: Record<string, unknown> | undefined;
      visitModel(target, (object) => {
        if ((object as { readonly id?: unknown }).id === id) {
          found = object as unknown as Record<string, unknown>;
        }
      });
      return found;
    };
    expect(fields(renewed, renamed.get('r') ?? '')).toMatchObject({
      source: renamed.get('a'),
      target: renamed.get('b'),
    });
    expect(fields(renewed, renamed.get('a') ?? '')).toMatchObject({
      profiles: [renamed.get('p')],
    });
    expect(fields(renewed, renamed.get('c') ?? '')).toMatchObject({
      source: renamed.get('oa'),
      target: renamed.get('ob'),
      archimateRelationship: renamed.get('r'),
    });
    expect(fields(renewed, renamed.get('ob') ?? '')).toMatchObject({
      archimateElement: renamed.get('b'),
      targetConnections: [renamed.get('c')],
    });
    expect(fields(renewed, renamed.get('ref') ?? '')).toMatchObject({
      referencedModel: renamed.get('v'),
    });
    // The original is left as it was.
    expect(idsOf(original)).toEqual(before);
  });

  it('keeps a reference to an ID that is not in the model', () => {
    const original = model();
    const dangling = {
      ...original,
      folders: original.folders.map((folder) =>
        folder.type === 'relations'
          ? {
              ...folder,
              elements: [
                createObject('AssignmentRelationship', { id: 'x', source: 'a', target: 'gone' }),
              ],
            }
          : folder,
      ),
    };
    const renewed = withNewIds(dangling, sequence('n'));
    const relations = renewed.folders.find((folder) => folder.type === 'relations');
    expect(relations?.elements[0]).toMatchObject({ target: 'gone' });
  });

  it('makes Archi-style IDs by default', () => {
    expect(withNewIds(model()).id).toMatch(/^id-[0-9a-f]{32}$/);
  });
});
