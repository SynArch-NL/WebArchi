// The import of a model into another (iteration 17): what Archi's own tests leave untested — the
// status log, specializations, images, the rebuild of a view, the reconnection of connections
// whose relationship changed ends, the class mismatch, and a model imported into itself. Archi's
// four tests are translated in packages/archimate-io/test/import-model.test.ts.

import { describe, expect, it, vi } from 'vitest';

import {
  ModelImportConflict,
  compareModels,
  createModel,
  createObject,
  importModel,
  visitModel,
  type ArchimateModel,
  type Folder,
  type ModelObject,
} from '../src/index.ts';

type Elements = Folder['elements'];

/** A model with the given contents of its top folders. */
function model(
  name: string,
  contents: Partial<Record<string, Elements>>,
  extra: Partial<ArchimateModel> = {},
): ArchimateModel {
  let count = 0;
  const base = createModel(name, { newId: () => `${name}-folder-${String(++count)}` });
  return {
    ...base,
    id: `${name}-model`,
    folders: base.folders.map((folder) => ({
      ...folder,
      elements: contents[folder.type] ?? [],
    })),
    ...extra,
  };
}

function bounds(x: number, y: number) {
  return createObject('Bounds', { x, y, width: 120, height: 55 });
}

function find(from: ArchimateModel, id: string): ModelObject | undefined {
  let found: ModelObject | undefined;
  visitModel(from, (object) => {
    if ((object as { id?: string }).id === id) {
      found ??= object;
    }
  });
  return found;
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const OTHER_PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 4, 5, 6]);

describe('importModel', () => {
  it('adds what the target lacks, with its IDs, and logs it as Archi does', () => {
    const actor = createObject('BusinessActor', { id: 'a', name: 'Actor' });
    const role = createObject('BusinessRole', { id: 'b', name: '' });
    const assignment = createObject('AssignmentRelationship', {
      id: 'r',
      source: 'a',
      target: 'b',
    });
    const source = model('source', {
      business: [actor, role],
      relations: [assignment],
      diagrams: [createObject('ArchimateDiagramModel', { id: 'v', name: 'View' })],
    });
    const result = importModel(
      { model: model('target', {}), images: new Map() },
      { model: source, images: new Map() },
    );
    expect(result.messages).toEqual([
      { level: 'info', code: 'ElementAdded', labels: ['Actor'], objectIds: ['a'] },
      { level: 'info', code: 'ElementAdded', labels: ['Business Role'], objectIds: ['b'] },
      {
        level: 'info',
        code: 'RelationshipAdded',
        labels: ['Assignment relation'],
        objectIds: ['r'],
      },
      { level: 'info', code: 'ViewAdded', labels: ['View'], objectIds: ['v'] },
    ]);
    expect(find(result.model, 'r')).toMatchObject({ source: 'a', target: 'b' });
    expect(
      result.model.folders.find((folder) => folder.type === 'business')?.elements,
    ).toHaveLength(2);
  });

  it('imports a model into itself without update: nothing changes, all is "not updated"', () => {
    const actor = createObject('BusinessActor', { id: 'a', name: 'Actor' });
    const user = createObject('Folder', { id: 'f', name: 'Mine', elements: [actor] });
    const self = model('self', {});
    const withFolder = {
      ...self,
      folders: self.folders.map((folder) =>
        folder.type === 'business' ? { ...folder, folders: [user] } : folder,
      ),
    };
    const result = importModel(
      { model: withFolder, images: new Map() },
      { model: withFolder, images: new Map() },
    );
    expect(compareModels(withFolder, result.model)).toEqual([]);
    expect(result.messages.map((message) => message.code)).toEqual([
      'FolderNotUpdated',
      'ElementNotUpdated',
    ]);
  });

  it('matches specializations by type and name without case, and copies their images once', () => {
    const sourceProfile = createObject('Profile', {
      id: 'sp',
      name: 'Customer',
      conceptType: 'BusinessActor',
      imagePath: 'images/customer.png',
    });
    const newProfile = createObject('Profile', {
      id: 'np',
      name: 'Partner',
      conceptType: 'BusinessActor',
      imagePath: 'images/partner.png',
    });
    const targetProfile = createObject('Profile', {
      id: 'tp',
      name: 'customer',
      conceptType: 'BusinessActor',
    });
    const source = model(
      'source',
      { business: [createObject('BusinessActor', { id: 'a', name: 'A', profiles: ['sp', 'np'] })] },
      { profiles: [sourceProfile, newProfile] },
    );
    const target = model(
      'target',
      { business: [createObject('BusinessActor', { id: 'a', name: 'A' })] },
      { profiles: [targetProfile] },
    );
    const images = new Map([
      ['images/customer.png', PNG],
      ['images/partner.png', OTHER_PNG],
    ]);
    const targetImages = new Map([['images/kept.png', OTHER_PNG]]);

    const kept = importModel({ model: target, images: targetImages }, { model: source, images });
    // Without update, the specializations of the existing actor stay, and the matching one too.
    expect(find(kept.model, 'a')).toMatchObject({ profiles: [] });
    expect(kept.model.profiles).toMatchObject([
      { id: 'tp', name: 'customer' },
      // The new one takes the image that the target has with the same bytes.
      { id: 'np', name: 'Partner', imagePath: 'images/kept.png' },
    ]);
    expect(kept.messages.map((message) => [message.code, message.labels])).toContainEqual([
      'SpecializationNotUpdated',
      ['Customer'],
    ]);

    const updated = importModel(
      { model: target, images: targetImages },
      { model: source, images },
      { update: true },
    );
    expect(find(updated.model, 'a')).toMatchObject({ profiles: ['tp', 'np'] });
    expect(updated.model.profiles[0]).toMatchObject({
      id: 'tp',
      name: 'Customer',
      imagePath: 'images/customer.png',
    });
    expect([...updated.images.keys()].sort()).toEqual(['images/customer.png', 'images/kept.png']);
  });

  it('rebuilds the content of an updated view from the source, and sets relationship ends by its connections', () => {
    const a = createObject('BusinessActor', { id: 'a', name: 'A' });
    const b = createObject('BusinessRole', { id: 'b', name: 'B' });
    const c = createObject('BusinessRole', { id: 'c', name: 'C' });
    const r = createObject('AssignmentRelationship', {
      id: 'r',
      name: 'R',
      source: 'a',
      target: 'b',
    });
    const sourceView = createObject('ArchimateDiagramModel', {
      id: 'v',
      name: 'V',
      children: [
        createObject('DiagramModelArchimateObject', {
          id: 'oa',
          archimateElement: 'a',
          bounds: bounds(0, 0),
          sourceConnections: [
            createObject('DiagramModelArchimateConnection', {
              id: 'x',
              archimateRelationship: 'r',
              source: 'oa',
              target: 'oc',
            }),
          ],
        }),
        createObject('DiagramModelArchimateObject', {
          id: 'oc',
          archimateElement: 'c',
          bounds: bounds(300, 0),
          targetConnections: ['x'],
        }),
      ],
    });
    const targetView = createObject('ArchimateDiagramModel', {
      id: 'v',
      name: 'V',
      children: [
        createObject('DiagramModelNote', { id: 'only-in-target', bounds: bounds(0, 200) }),
      ],
    });
    const source = model('source', {
      business: [a, b, c],
      relations: [r],
      diagrams: [sourceView],
    });
    const target = model('target', {
      business: [a, b, c],
      relations: [r],
      diagrams: [targetView],
    });
    const result = importModel(
      { model: target, images: new Map() },
      { model: source, images: new Map() },
      { update: true },
    );
    const view = find(result.model, 'v') as unknown as { children: { id: string }[] };
    expect(view.children.map((child) => child.id)).toEqual(['oa', 'oc']);
    expect(find(result.model, 'only-in-target')).toBeUndefined();
    expect(find(result.model, 'oc')).toMatchObject({ targetConnections: ['x'] });
    // The connection joins A and C, so the relationship now does, as Archi's connect makes it.
    expect(find(result.model, 'r')).toMatchObject({ source: 'a', target: 'c' });
    expect(result.messages).toContainEqual({
      level: 'warning',
      code: 'RelationshipReconnected',
      labels: ['R', 'A', 'C'],
      objectIds: ['r', 'a', 'c'],
    });
  });

  it('orders the connections that end at an object once, also when source objects share its ID', () => {
    // Figures of a view that share an ID, which the model checker refuses in the model that the
    // import gives: each sorted the list of the one figure that the ID finds, so the work grew
    // with their number times the list's length (11,000 such figures and 11,000 connections,
    // within the capacity budget, held the thread of the requests for 2.5 s; issue #358).
    const a = createObject('BusinessActor', { id: 'a', name: 'A' });
    const b = createObject('BusinessRole', { id: 'b', name: 'B' });
    const r = createObject('AssignmentRelationship', { id: 'r', source: 'a', target: 'b' });
    const connections = ['x1', 'x2', 'x3'];
    /** The number of sorts that the import does with the given copies of the target figure. */
    const sortsWith = (copies: number) => {
      const view = createObject('ArchimateDiagramModel', {
        id: 'v',
        name: 'V',
        children: [
          createObject('DiagramModelArchimateObject', {
            id: 'oa',
            archimateElement: 'a',
            bounds: bounds(0, 0),
            sourceConnections: connections.map((id) =>
              createObject('DiagramModelArchimateConnection', {
                id,
                archimateRelationship: 'r',
                source: 'oa',
                target: 'ob',
              }),
            ),
          }),
          ...Array.from({ length: copies }, () =>
            createObject('DiagramModelArchimateObject', {
              id: 'ob',
              archimateElement: 'b',
              bounds: bounds(300, 0),
              targetConnections: [...connections].reverse(),
            }),
          ),
        ],
      });
      const source = model('source', { business: [a, b], relations: [r], diagrams: [view] });
      const sort = vi.spyOn(Array.prototype, 'sort');
      try {
        const result = importModel(
          { model: model('target', {}), images: new Map() },
          { model: source, images: new Map() },
          { update: false },
        );
        const sorts = sort.mock.calls.length;
        // The figure that the connections end at, the last with the ID, lists them in the
        // source's order, as before.
        const lists: unknown[] = [];
        visitModel(result.model, (object) => {
          if ((object as { id?: string }).id === 'ob') {
            lists.push((object as { targetConnections?: unknown }).targetConnections);
          }
        });
        expect(lists).toHaveLength(copies);
        expect(lists.at(-1)).toEqual(['x3', 'x2', 'x1']);
        return sorts;
      } finally {
        sort.mockRestore();
      }
    };
    expect(sortsWith(1)).toBeGreaterThan(0);
    expect(sortsWith(20)).toBe(sortsWith(1));
  });

  it('reconnects or removes the connections of a relationship whose ends changed', () => {
    const a = createObject('BusinessActor', { id: 'a', name: 'A' });
    const b = createObject('BusinessRole', { id: 'b', name: 'B' });
    const c = createObject('BusinessRole', { id: 'c', name: 'C' });
    const r = createObject('AssignmentRelationship', {
      id: 'r',
      name: 'R',
      source: 'a',
      target: 'b',
    });
    const connected = (view: string, withC: boolean) =>
      createObject('ArchimateDiagramModel', {
        id: view,
        name: view.toUpperCase(),
        children: [
          createObject('DiagramModelArchimateObject', {
            id: `${view}-a`,
            archimateElement: 'a',
            bounds: bounds(0, 0),
            sourceConnections: [
              createObject('DiagramModelArchimateConnection', {
                id: `${view}-x`,
                archimateRelationship: 'r',
                source: `${view}-a`,
                target: `${view}-b`,
              }),
            ],
          }),
          createObject('DiagramModelArchimateObject', {
            id: `${view}-b`,
            archimateElement: 'b',
            bounds: bounds(300, 0),
            targetConnections: [`${view}-x`],
          }),
          ...(withC
            ? [
                createObject('DiagramModelArchimateObject', {
                  id: `${view}-c`,
                  archimateElement: 'c',
                  bounds: bounds(300, 200),
                }),
              ]
            : []),
        ],
      });
    const target = model('target', {
      business: [a, b, c],
      relations: [r],
      diagrams: [connected('v', false), connected('w', true)],
    });
    // The source has the relationship from A to C, and no views.
    const source = model('source', {
      business: [a, b, c],
      relations: [{ ...r, target: 'c' }],
    });
    const result = importModel(
      { model: target, images: new Map() },
      { model: source, images: new Map() },
      { update: true },
    );
    expect(find(result.model, 'v-x')).toBeUndefined();
    expect(find(result.model, 'v-b')).toMatchObject({ targetConnections: [] });
    expect(find(result.model, 'w-x')).toMatchObject({ source: 'w-a', target: 'w-c' });
    expect(find(result.model, 'w-c')).toMatchObject({ targetConnections: ['w-x'] });
    expect(result.messages.filter((message) => message.level === 'warning')).toEqual([
      { level: 'warning', code: 'ConnectionRemoved', labels: ['R', 'V'], objectIds: ['v-x', 'v'] },
      {
        level: 'warning',
        code: 'ConnectionTargetChanged',
        labels: ['R', 'W'],
        objectIds: ['w-x', 'w'],
      },
    ]);
  });

  it('moves an existing concept to the folder of the source with update', () => {
    const actor = createObject('BusinessActor', { id: 'a', name: 'A' });
    const target = model('target', { business: [actor] });
    const sub = createObject('Folder', { id: 'f', name: 'Actors', elements: [actor] });
    const base = model('source', {});
    const source = {
      ...base,
      folders: base.folders.map((folder) =>
        folder.type === 'business' ? { ...folder, folders: [sub] } : folder,
      ),
    };
    const result = importModel(
      { model: target, images: new Map() },
      { model: source, images: new Map() },
      { update: true },
    );
    const business = result.model.folders.find((folder) => folder.type === 'business');
    expect(business?.elements).toEqual([]);
    expect(
      business?.folders.map((folder) => [folder.id, folder.elements.map((e) => e.id)]),
    ).toEqual([['f', ['a']]]);
    expect(result.messages.map((message) => message.code)).toEqual([
      'FolderAdded',
      'ElementSynchronized',
    ]);
  });

  it('imports the ends of a relationship that come later in the source first', () => {
    const relationFirst = createModel('first');
    const actor = createObject('BusinessActor', { id: 'a' });
    const role = createObject('BusinessRole', { id: 'b' });
    const r = createObject('AssignmentRelationship', { id: 'r', source: 'a', target: 'b' });
    // The relations folder before the business folder.
    const relations = relationFirst.folders.find((folder) => folder.type === 'relations');
    const business = relationFirst.folders.find((folder) => folder.type === 'business');
    if (relations === undefined || business === undefined) {
      throw new Error('no folders');
    }
    const source: ArchimateModel = {
      ...relationFirst,
      folders: [
        { ...relations, elements: [r] },
        { ...business, elements: [actor, role] },
      ],
    };
    const result = importModel(
      { model: model('target', {}), images: new Map() },
      { model: source, images: new Map() },
    );
    expect(result.messages.map((message) => [message.code, message.objectIds[0]])).toEqual([
      ['RelationshipAdded', 'r'],
      ['ElementAdded', 'a'],
      ['ElementAdded', 'b'],
      ['ElementNotUpdated', 'a'],
      ['ElementNotUpdated', 'b'],
    ]);
    expect(find(result.model, 'r')).toMatchObject({ source: 'a', target: 'b' });
  });

  it('refuses an object with the ID of a target object of another class, changing nothing', () => {
    const target = model('target', {
      business: [createObject('BusinessActor', { id: 'same', name: 'Actor' })],
    });
    const source = model('source', {
      business: [createObject('BusinessRole', { id: 'same', name: 'Role' })],
    });
    const before = JSON.stringify(target);
    expect(() =>
      importModel({ model: target, images: new Map() }, { model: source, images: new Map() }),
    ).toThrow(
      new ModelImportConflict(
        'ClassMismatch',
        'Found object with same id but different class: BusinessRole same',
        'same',
      ),
    );
    expect(JSON.stringify(target)).toBe(before);
  });

  it('refuses a view whose object shows a concept that the target does not get', () => {
    const view = createObject('ArchimateDiagramModel', {
      id: 'v',
      children: [
        createObject('DiagramModelArchimateObject', {
          id: 'o',
          archimateElement: 'nowhere',
          bounds: bounds(0, 0),
        }),
      ],
    });
    expect(() =>
      importModel(
        { model: model('target', {}), images: new Map() },
        { model: model('source', { diagrams: [view] }), images: new Map() },
      ),
    ).toThrow('Could not find concept in target: o');
  });

  it('updates the model and its top-level folders only with updateAll', () => {
    const source = model(
      'source',
      {},
      {
        name: 'Source',
        purpose: 'Why',
        properties: [createObject('Property', { key: 'k', value: 'v' })],
      },
    );
    const target = model('target', {}, { name: 'Target' });
    expect(
      importModel(
        { model: target, images: new Map() },
        { model: source, images: new Map() },
        { update: true },
      ).model,
    ).toMatchObject({ name: 'Target', purpose: '', properties: [] });
    const all = importModel(
      { model: target, images: new Map() },
      { model: source, images: new Map() },
      { updateAll: true },
    );
    expect(all.model).toMatchObject({
      name: 'Source',
      purpose: 'Why',
      properties: [{ key: 'k', value: 'v' }],
      // The model keeps its own ID.
      id: 'target-model',
    });
    expect(all.messages[0]).toMatchObject({ code: 'ModelSynchronized', labels: ['Source'] });
  });
});
