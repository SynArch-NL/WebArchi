// Generate View through the app-api (iteration 14): the generateView operation on Archisurance,
// as Archi's GenerateViewCommand makes the view, laid out by ELK without overlapping objects,
// with its inverse and its refusals. Archi has no tests of GenerateViewCommand.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import {
  indexModel,
  isElementType,
  relationshipGraphOf,
  visitModel,
  type ConceptType,
  type ModelObject,
} from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import { LAYOUT_QUEUE_LENGTH, LayoutTimeout, layeredLayout } from '../src/models/layout.ts';
import type {
  Operation,
  OperationErrorResponse,
  OperationResult,
} from '../src/models/operations-contract.ts';
import type { FolderResponse, ViewContent } from '../src/models/read-contract.ts';
import { exists, operate, operationsApp } from './operations-app.ts';
import { slowGraph, slowModel } from './slow-layout.ts';

type Fields = Record<string, unknown>;

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
const index = indexModel(archisurance);
const graph = relationshipGraphOf(index);

/** The elements of Archisurance, with their names and classes. */
const elements: { id: string; name: string; type: string }[] = [];
visitModel(archisurance, (object: ModelObject) => {
  const values = object as unknown as { id?: string; name?: string; eClass: string };
  if (values.id !== undefined && isElementType(values.eClass)) {
    elements.push({ id: values.id, name: values.name ?? '', type: values.eClass });
  }
});
const named = (name: string) => {
  const found = elements.find((element) => element.name === name);
  if (found === undefined) {
    throw new Error(`Archisurance has no ${name}`);
  }
  return found;
};
const degree = (id: string) => [...graph.outgoing(id), ...graph.incoming(id)].length;

async function apply(app: AppInstance, operation: Operation) {
  const response = await operate(app, operation);
  expect(response.statusCode, response.body).toBe(200);
  return response.json<OperationResult>();
}

async function viewOf(app: AppInstance, viewId: string): Promise<ViewContent> {
  const response = await app.inject({ url: `/api/models/m1/views/${viewId}` });
  expect(response.statusCode).toBe(200);
  return response.json<ViewContent>();
}

const generate = (elementIds: string[], extra: Partial<Fields> = {}): Operation => ({
  type: 'generateView',
  elements: elementIds,
  viewpoint: '',
  name: 'Generated',
  allConnections: false,
  ...extra,
});

/** The objects and connections of a view (top-level: a generated view nests nothing). */
function partsOf(view: Fields) {
  const objects = (view.children as Fields[] | undefined) ?? [];
  const connections: Fields[] = [];
  const visit = (owner: Fields) => {
    for (const connection of (owner.sourceConnections as Fields[] | undefined) ?? []) {
      connections.push(connection);
      visit(connection);
    }
  };
  objects.forEach(visit);
  return { objects, connections };
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}
const boxOf = (object: Fields) => object.bounds as Box;
const overlap = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

function expectNoOverlap(objects: readonly Fields[]) {
  for (const [at, a] of objects.entries()) {
    for (const b of objects.slice(at + 1)) {
      expect(overlap(boxOf(a), boxOf(b)), `${String(a.id)} and ${String(b.id)}`).toBe(false);
    }
  }
}

describe('Generate View (GenerateViewCommand)', { timeout: 60_000 }, () => {
  it('shows the element and those related to it, with the connections of the element', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const client = named('Client');
    const result = await apply(app, { ...generate([client.id]), id: 'generated' } as Operation);

    expect(result.versions.map(({ target }) => target)).toEqual([
      { kind: 'view', id: 'generated' },
    ]);
    const content = await viewOf(app, 'generated');
    expect(content.view).toMatchObject({ name: 'Generated', viewpoint: '' });
    const { objects, connections } = partsOf(content.view);
    const shown = new Set(objects.map((object) => object.archimateElement));
    const related = new Set(
      [...graph.outgoing(client.id)].map((relationship) => relationship.target.id),
    );
    for (const relationship of graph.incoming(client.id)) {
      related.add(relationship.source.id);
    }
    expect(shown).toEqual(new Set([client.id, ...related]));
    // Every relationship of Client, none between two related elements.
    expect(connections.length).toBe(degree(client.id));
    expectNoOverlap(objects);
    for (const object of objects) {
      expect(boxOf(object).x % 12).toBe(0);
      expect(boxOf(object).width).toBeGreaterThan(0);
    }

    // The view is at the end of the top-level Views folder, and the inverse deletes it.
    const tree = (await app.inject({ url: '/api/models/m1/tree' })).json<{
      items: { id: string; folderType?: string }[];
    }>();
    const views = tree.items.find((item) => item.folderType === 'diagrams');
    const folder = (
      await app.inject({ url: `/api/models/m1/tree/${views?.id ?? ''}` })
    ).json<FolderResponse>();
    expect(folder.items.some((item) => item.id === 'generated')).toBe(true);
    await apply(app, result.inverse);
    expect(await exists(app, { kind: 'view', id: 'generated' })).toBe(false);
  });

  it('adds every connection between the elements with "Add all available connections"', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const hub = [...elements].sort((a, b) => degree(b.id) - degree(a.id))[0];
    if (hub === undefined) {
      throw new Error('No elements');
    }
    await apply(app, { ...generate([hub.id]), id: 'some' } as Operation);
    await apply(app, { ...generate([hub.id], { allConnections: true }), id: 'all' } as Operation);
    const some = partsOf((await viewOf(app, 'some')).view);
    const all = partsOf((await viewOf(app, 'all')).view);

    expect(all.objects.length).toBe(some.objects.length);
    expect(all.connections.length).toBeGreaterThanOrEqual(some.connections.length);
    expectNoOverlap(all.objects);
  });

  it('leaves out the related elements that the viewpoint does not allow', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const client = named('Client');
    await apply(app, {
      ...generate([client.id], { viewpoint: 'organization' }),
      id: 'organization',
    } as Operation);
    const { objects } = partsOf((await viewOf(app, 'organization')).view);
    const allowed = new Set([
      'BusinessActor',
      'BusinessRole',
      'BusinessCollaboration',
      'BusinessInterface',
      'Location',
      'Junction',
      'Grouping',
    ]);
    for (const object of objects) {
      const type = index.byId.get(String(object.archimateElement))?.eClass as ConceptType;
      expect(allowed.has(type), type).toBe(true);
    }
  });

  it('lays out views of the elements with the most relationships without overlap', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const busiest = [...elements].sort((a, b) => degree(b.id) - degree(a.id)).slice(0, 6);
    for (const [at, element] of busiest.entries()) {
      const id = `busy-${String(at)}`;
      await apply(app, { ...generate([element.id], { allConnections: true }), id } as Operation);
      expectNoOverlap(partsOf((await viewOf(app, id)).view).objects);
    }
    // Several elements at once.
    await apply(app, {
      ...generate(
        busiest.map(({ id }) => id),
        { allConnections: true },
      ),
      id: 'together',
    } as Operation);
    expectNoOverlap(partsOf((await viewOf(app, 'together')).view).objects);
  });

  it('refuses what is not an element, an unknown element, and viewpoints that do not fit', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const refused = async (operation: Operation) => {
      const response = await operate(app, operation);
      return [response.statusCode, response.json<OperationErrorResponse>().code];
    };
    const relationship = [...graph.outgoing(named('Client').id)][0];
    expect(await refused(generate([relationship?.id ?? '']))).toEqual([400, 'NotApplicable']);
    expect(await refused(generate(['nothing']))).toEqual([404, 'ObjectNotFound']);
    const application = elements.find((element) => element.type === 'ApplicationComponent');
    expect(await refused(generate([application?.id ?? ''], { viewpoint: 'organization' }))).toEqual(
      [400, 'NotApplicable'],
    );
    expect(await refused(generate([named('Client').id], { viewpoint: 'no-such' }))).toEqual([
      400,
      'UnknownViewpoint',
    ]);
  });

  it('refuses a view whose layout does not finish within its budget, and writes nothing (#294)', async () => {
    // No layout finishes within no time: the budget stands for a graph that takes too long.
    const { app, healthyData } = await operationsApp([['m1', archisurance]], {
      layoutLimits: { budgetMs: 0 },
    });
    const client = named('Client');
    const stored = healthyData.stored().length;

    for (const dryRun of [true, false]) {
      const response = await operate(app, generate([client.id], { id: 'late' }), { dryRun });

      expect(response.statusCode).toBe(503);
      expect(response.json<OperationErrorResponse>()).toMatchObject({
        code: 'LayoutTimeout',
        message:
          `The view would hold ${String(degree(client.id) + 1)} objects and ` +
          `${String(degree(client.id))} connections, and its layout did not finish within 0 s; ` +
          'generate the view for fewer elements',
      });
    }
    expect(await exists(app, { kind: 'view', id: 'late' })).toBe(false);
    expect(healthyData.stored()).toHaveLength(stored);

    // The layout after one that was stopped is made as any other.
    const { app: inTime } = await operationsApp([['m1', archisurance]]);
    await apply(inTime, generate([client.id], { id: 'in-time' }));
    expect(await exists(inTime, { kind: 'view', id: 'in-time' })).toBe(true);
  });

  it('refuses a view whose layout takes more memory than it may, and writes nothing (#294)', async () => {
    // A model whose generated view takes some hundreds of megabytes, with a quarter of that.
    const { model, elements: actors } = slowModel();
    const { app, healthyData } = await operationsApp([['m1', model]], {
      layoutLimits: { memoryMb: 64, budgetMs: 50_000 },
    });
    const stored = healthyData.stored().length;

    const response = await operate(app, generate(actors, { id: 'large', allConnections: true }));

    // Before, the end of the layout by its memory was an error of the app-api: 500.
    expect(response.statusCode).toBe(503);
    expect(response.json<OperationErrorResponse>()).toMatchObject({
      code: 'LayoutOutOfMemory',
      message:
        'The view would hold 200 objects and 400 connections, and its layout took more memory ' +
        'than the 64 MiB it may; generate the view for fewer elements',
    });
    expect(await exists(app, { kind: 'view', id: 'large' })).toBe(false);
    expect(healthyData.stored()).toHaveLength(stored);

    // The app-api goes on, and the next layout is made.
    const [first] = actors;
    await apply(app, generate([first ?? ''], { id: 'small' }));
    expect(await exists(app, { kind: 'view', id: 'small' })).toBe(true);
  }, 60_000);

  it('refuses a view whose layout is not begun in time behind another one as busy (#294)', async () => {
    const { app, healthyData } = await operationsApp([['m1', archisurance]], {
      layoutLimits: { waitMs: 100 },
    });
    const client = named('Client');
    const stored = healthyData.stored().length;
    // Another layout has the turn, for longer than this view's may wait.
    const { nodes, edges } = slowGraph();
    const other = expect(layeredLayout(nodes, edges, { budgetMs: 1000 })).rejects.toBeInstanceOf(
      LayoutTimeout,
    );

    const response = await operate(app, generate([client.id], { id: 'waited' }));

    // The view is small and its layout never ran: the answer does not advise fewer elements.
    expect(response.statusCode).toBe(503);
    expect(response.json<OperationErrorResponse>()).toMatchObject({
      code: 'LayoutBusy',
      message:
        'The layout of the view was not begun within 0.1 s, behind the layouts of other ' +
        'views; generate the view again in a moment',
    });
    expect(await exists(app, { kind: 'view', id: 'waited' })).toBe(false);
    expect(healthyData.stored()).toHaveLength(stored);

    // With the wait of every layout, the same view is generated once the other has ended.
    const { app: patient } = await operationsApp([['m1', archisurance]]);
    await apply(patient, generate([client.id], { id: 'waited' }));
    expect(await exists(patient, { kind: 'view', id: 'waited' })).toBe(true);
    await other;
  }, 60_000);

  it('refuses at once a view whose layout finds as many waiting as may, as busy (#451)', async () => {
    const { app, healthyData } = await operationsApp([['m1', archisurance]]);
    const client = named('Client');
    const stored = healthyData.stored().length;
    // Another layout has the turn, and as many as may wait behind it.
    const { nodes, edges } = slowGraph();
    const other = expect(layeredLayout(nodes, edges, { budgetMs: 1000 })).rejects.toBeInstanceOf(
      LayoutTimeout,
    );
    const two = [
      { id: 'a', width: 120, height: 55 },
      { id: 'b', width: 120, height: 55 },
    ];
    const waiting = Array.from({ length: LAYOUT_QUEUE_LENGTH }, () =>
      layeredLayout(two, [{ id: 'r', source: 'a', target: 'b' }]),
    );

    const response = await operate(app, generate([client.id], { id: 'beyond' }));

    expect(response.statusCode).toBe(503);
    expect(response.json<OperationErrorResponse>()).toMatchObject({
      code: 'LayoutBusy',
      message:
        `The layout of the view was not begun: the layouts of ${String(LAYOUT_QUEUE_LENGTH)} ` +
        'other views wait for their turn; generate the view again in a moment',
    });
    expect(await exists(app, { kind: 'view', id: 'beyond' })).toBe(false);
    expect(healthyData.stored()).toHaveLength(stored);
    await other;
    // The layouts that waited are made.
    for (const places of await Promise.all(waiting)) {
      expect(places.size).toBe(2);
    }
  }, 60_000);
});
