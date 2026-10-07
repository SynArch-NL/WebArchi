import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  checkModel,
  compareModels,
  createModel,
  createObject,
  modelsEqual,
  type ArchimateModel,
  type Folder,
} from '../src/index.ts';
import { archimateModel } from '../testing/model-arbitrary.ts';

/** Property-based tests run many models; they get more than the default 5 seconds. */
const PROPERTY_TIMEOUT = 30_000;

function sample(): ArchimateModel {
  let next = 0;
  const model = createModel('Sample', { newId: () => `id-${String(++next)}` });
  const folder = (type: string): Folder => {
    const found = model.folders.find((item) => item.type === type);
    if (found === undefined) {
      throw new Error(`no ${type} folder`);
    }
    return found;
  };
  const business = folder('business');
  const views = folder('diagrams');
  const withBusiness: Folder = {
    ...business,
    folders: [
      createObject('Folder', { id: 'sub-1', name: 'A' }),
      createObject('Folder', { id: 'sub-2', name: 'B' }),
    ],
    elements: [
      createObject('BusinessActor', {
        id: 'a1',
        name: 'Actor',
        features: [
          createObject('Feature', { name: 'x', value: '1' }),
          createObject('Feature', { name: 'y', value: '2' }),
        ],
      }),
      createObject('BusinessRole', { id: 'a2', name: 'Role' }),
    ],
  };
  const withViews: Folder = {
    ...views,
    elements: [
      createObject('ArchimateDiagramModel', {
        id: 'v1',
        children: [
          createObject('DiagramModelArchimateObject', {
            id: 'd1',
            archimateElement: 'a1',
            bounds: createObject('Bounds', { x: 10, y: 20 }),
            targetConnections: ['c1', 'c2'],
          }),
          createObject('DiagramModelNote', {
            id: 'n1',
            properties: [
              createObject('Property', { key: 'k1' }),
              createObject('Property', { key: 'k2' }),
            ],
          }),
        ],
      }),
    ],
  };
  return {
    ...model,
    folders: model.folders.map((folder) =>
      folder.type === 'business' ? withBusiness : folder.type === 'diagrams' ? withViews : folder,
    ),
  };
}

/** The sample with one folder changed. */
function changed(type: string, change: (folder: Folder) => Folder): ArchimateModel {
  const model = sample();
  return {
    ...model,
    folders: model.folders.map((folder) => (folder.type === type ? change(folder) : folder)),
  };
}

const changeView = (change: (view: Record<string, unknown>) => Record<string, unknown>) =>
  changed('diagrams', (folder) => ({
    ...folder,
    elements: folder.elements.map((view) => change(view as never) as never),
  }));

describe('compareModels', () => {
  it('finds no difference between equal models', () => {
    expect(compareModels(sample(), sample())).toEqual([]);
    expect(modelsEqual(sample(), sample())).toBe(true);
  });

  it('names the path of a changed value', () => {
    const renamed = changed('business', (folder) => ({
      ...folder,
      elements: folder.elements.map((element) =>
        element.id === 'a1' ? { ...element, name: 'Customer' } : element,
      ),
    }));
    expect(compareModels(sample(), renamed)).toEqual([
      { path: 'folders[id-2].elements[a1].name', left: 'Actor', right: 'Customer' },
    ]);
  });

  it('names missing and extra objects by ID, and objects of another class', () => {
    const other = changed('business', (folder) => ({
      ...folder,
      elements: [
        createObject('BusinessCollaboration', { id: 'a2', name: 'Role' }),
        createObject('BusinessEvent', { id: 'a3' }),
      ],
    }));
    expect(compareModels(sample(), other)).toEqual([
      {
        path: 'folders[id-2].elements[a1]',
        left: { eClass: 'BusinessActor', id: 'a1' },
        right: undefined,
      },
      {
        path: 'folders[id-2].elements[a2]',
        left: { eClass: 'BusinessRole', id: 'a2' },
        right: { eClass: 'BusinessCollaboration', id: 'a2' },
      },
      {
        path: 'folders[id-2].elements[a3]',
        left: undefined,
        right: { eClass: 'BusinessEvent', id: 'a3' },
      },
    ]);
  });

  it('compares objects without an ID by position, and single contained objects', () => {
    const other = changeView((view) => ({
      ...view,
      children: (view.children as Record<string, unknown>[]).map((child) =>
        child.id === 'd1'
          ? { ...child, bounds: createObject('Bounds', { x: 11, y: 20 }) }
          : { ...child, properties: [createObject('Property', { key: 'k1' })] },
      ),
    }));
    expect(compareModels(sample(), other)).toEqual([
      { path: 'folders[id-9].elements[v1].children[d1].bounds.x', left: 10, right: 11 },
      {
        path: 'folders[id-9].elements[v1].children[n1].properties[1]',
        left: { eClass: 'Property' },
        right: undefined,
      },
    ]);
  });

  it('counts the order of every list, unless it is one that Archi does not show', () => {
    const reordered = changed('business', (folder) => ({
      ...folder,
      folders: [...folder.folders].reverse(),
      elements: folder.elements.map((element) => ({
        ...element,
        features: [...element.features].reverse(),
      })),
    }));
    const withTargets = changeView((view) => ({
      ...view,
      children: (view.children as Record<string, unknown>[]).map((child) =>
        child.id === 'd1' ? { ...child, targetConnections: ['c2', 'c1'] } : child,
      ),
    }));
    expect(compareModels(sample(), reordered).map((difference) => difference.path)).toEqual([
      'folders[id-2].folders (order)',
      'folders[id-2].elements[a1].features[0].name',
      'folders[id-2].elements[a1].features[0].value',
      'folders[id-2].elements[a1].features[1].name',
      'folders[id-2].elements[a1].features[1].value',
    ]);
    expect(compareModels(sample(), reordered, { ignoreUnshownOrder: true })).toEqual([]);
    expect(compareModels(sample(), withTargets).map((difference) => difference.path)).toEqual([
      'folders[id-9].elements[v1].children[d1].targetConnections',
    ]);
    expect(modelsEqual(sample(), withTargets, { ignoreUnshownOrder: true })).toBe(true);

    // The order of the children of a view (their z-order) always counts.
    const restacked = changeView((view) => ({
      ...view,
      children: [...(view.children as unknown[])].reverse(),
    }));
    expect(compareModels(sample(), restacked, { ignoreUnshownOrder: true })).toEqual([
      {
        path: 'folders[id-9].elements[v1].children (order)',
        left: ['d1', 'n1'],
        right: ['n1', 'd1'],
      },
    ]);
  });

  it('treats a missing value and an absent optional value alike only when both are absent', () => {
    const withColour = changeView((view) => ({
      ...view,
      children: (view.children as Record<string, unknown>[]).map((child) =>
        child.id === 'n1' ? { ...child, fillColor: '' } : child,
      ),
    }));
    expect(compareModels(sample(), withColour)).toEqual([
      { path: 'folders[id-9].elements[v1].children[n1].fillColor', left: undefined, right: '' },
    ]);
  });
});

describe('the model arbitrary', () => {
  it(
    'generates models that the model checker accepts and that equal themselves',
    () => {
      fc.assert(
        fc.property(archimateModel, (model) => {
          expect(checkModel(model)).toEqual([]);
          expect(compareModels(model, structuredClone(model))).toEqual([]);
        }),
        { numRuns: 200 },
      );
    },
    PROPERTY_TIMEOUT,
  );
});
