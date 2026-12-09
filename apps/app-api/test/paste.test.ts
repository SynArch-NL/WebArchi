// Copy and paste through the app-api (iteration 14): the snapshot read and the paste operation, with
// the cases of Archi's CopySnapshotTests (archi-master/tests/com.archimatetool.editor.tests/src/com/
// archimatetool/editor/diagram/actions/) on Archisurance's Layered View into the same view, a new
// view, and another model; references or copies, Paste Special, specializations and images into
// another model, the inverse, and the refusals.

import { readFileSync } from 'node:fs';

import { loadArchimateFile } from '@webarchi/archimate-io';
import { isImageName, visitModel, type ArchimateModel } from '@webarchi/core';
import { describe, expect, it } from 'vitest';

import type { AppInstance } from '../src/app-instance.ts';
import type {
  CopySnapshot,
  Operation,
  OperationErrorResponse,
  OperationResult,
} from '../src/models/operations-contract.ts';
import type { ConceptDetails, ImagesResponse, ViewContent } from '../src/models/read-contract.ts';
import { operate, operationsApp } from './operations-app.ts';

type Fields = Record<string, unknown>;

const ARCHISURANCE = new URL(
  '../../../archi-master/tests/com.archimatetool.testsupport/testdata/models/Archisurance.archimate',
  import.meta.url,
);
const archisurance = loadArchimateFile(new Uint8Array(readFileSync(ARCHISURANCE))).model;
const LAYERED_VIEW = '4056';
/** Archi's testCopySnapshot.archimate, whose view fc8a98df has 8 objects and 11 connections. */
const COPY_SNAPSHOT = loadArchimateFile(
  new Uint8Array(
    readFileSync(
      new URL(
        '../../../archi-master/tests/com.archimatetool.editor.tests/testdata/models/testCopySnapshot.archimate',
        import.meta.url,
      ),
    ),
  ),
).model;
const COPY_SNAPSHOT_VIEW = 'fc8a98df';

const topFolder = (model: ArchimateModel, type: string) =>
  (model.folders.find((folder) => folder.type === type) as { id: string } | undefined)?.id ?? '';
const VIEWS = topFolder(archisurance, 'diagrams');

async function apply(app: AppInstance, operation: Operation, modelId = 'm1') {
  const response = await operate(app, operation, { modelId });
  expect(response.statusCode, JSON.stringify(response.json())).toBe(200);
  return response.json<OperationResult>();
}

async function refused(app: AppInstance, operation: Operation, modelId = 'm1') {
  const response = await operate(app, operation, { modelId });
  return { status: response.statusCode, body: response.json<OperationErrorResponse>() };
}

async function newView(app: AppInstance, modelId = 'm1', id = `view-${modelId}`): Promise<string> {
  await apply(
    app,
    { type: 'createView', folder: VIEWS, viewType: 'ArchimateDiagramModel', id },
    modelId,
  );
  return id;
}

async function viewOf(app: AppInstance, viewId: string, modelId = 'm1'): Promise<ViewContent> {
  const response = await app.inject({ url: `/api/models/${modelId}/views/${viewId}` });
  expect(response.statusCode).toBe(200);
  return response.json<ViewContent>();
}

async function snapshotOf(
  app: AppInstance,
  viewId: string,
  components: readonly string[],
  modelId = 'm1',
): Promise<CopySnapshot> {
  const response = await app.inject({
    method: 'POST',
    url: `/api/models/${modelId}/views/${viewId}/snapshot`,
    payload: { components },
  });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<CopySnapshot>();
}

/** Every component of a view, nested ones and connections included (eAllContents). */
function componentsOf(container: unknown): Fields[] {
  const result: Fields[] = [];
  const visit = (item: Fields) => {
    result.push(item);
    for (const nested of (item.sourceConnections as Fields[] | undefined) ?? []) {
      visit(nested);
    }
    for (const child of (item.children as Fields[] | undefined) ?? []) {
      visit(child);
    }
  };
  for (const child of ((container as Fields).children as Fields[] | undefined) ?? []) {
    visit(child);
  }
  return result;
}
const isConnection = (item: Fields) => String(item.eClass).endsWith('Connection');
const counts = (items: readonly Fields[]) => ({
  objects: items.filter((item) => !isConnection(item)).length,
  connections: items.filter(isConnection).length,
});
const conceptOf = (item: Fields) =>
  (item.archimateElement ?? item.archimateRelationship) as string | undefined;

async function concept(app: AppInstance, id: string, modelId = 'm1') {
  const response = await app.inject({ url: `/api/models/${modelId}/concepts/${id}` });
  return response.statusCode === 200 ? response.json<ConceptDetails>() : undefined;
}

const ORIGIN = { x: 10, y: 10 };

describe('the snapshot read', { timeout: 60_000 }, () => {
  it('copies the top-level objects with their children and connections, and the concepts', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const view = await viewOf(app, LAYERED_VIEW);
    const all = componentsOf(view.view);
    const snapshot = await snapshotOf(
      app,
      LAYERED_VIEW,
      all.map((item) => String(item.id)),
    );

    expect(snapshot.model).toBe('m1');
    expect(snapshot.viewClass).toBe('ArchimateDiagramModel');
    expect(
      counts([...componentsOf({ children: snapshot.objects }), ...snapshot.connections]),
    ).toEqual({
      objects: 37,
      connections: 28,
    });
    expect(snapshot.objects.length).toBeLessThan(37);
    const shown = new Set(all.map(conceptOf).filter((id) => id !== undefined));
    expect(new Set(snapshot.concepts.map((item) => item.id))).toEqual(shown);
    // The concepts come in full: documentation and properties too.
    const withDocumentation = snapshot.concepts.filter(
      (item) => typeof item.documentation === 'string' && item.documentation !== '',
    );
    expect(withDocumentation.length).toBeGreaterThan(0);
  });

  it('answers 404 for a view that the model does not have', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const response = await app.inject({
      method: 'POST',
      url: '/api/models/m1/views/nothing/snapshot',
      payload: { components: ['x'] },
    });
    expect(response.statusCode).toBe(404);
  });
});

describe('pasting (CopySnapshotTests through the operation)', { timeout: 60_000 }, () => {
  it('testGetPasteCommand: into a new view of the model, as references', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const all = componentsOf((await viewOf(app, LAYERED_VIEW)).view);
    const snapshot = await snapshotOf(
      app,
      LAYERED_VIEW,
      all.map((item) => String(item.id)),
    );
    const target = await newView(app);

    const result = await apply(app, { type: 'paste', view: target, snapshot, offset: ORIGIN });
    const pasted = componentsOf((await viewOf(app, target)).view);

    expect(counts(pasted)).toEqual(counts(all));
    expect(result.pasted).toEqual(
      ((await viewOf(app, target)).view.children as Fields[]).map((item) => item.id),
    );
    // References: the same concepts, no new ones.
    expect(new Set(pasted.map(conceptOf))).toEqual(new Set(all.map(conceptOf)));
    const ids = new Set(all.map((item) => item.id));
    expect(pasted.some((item) => ids.has(item.id))).toBe(false);
  });

  it('testDiagramCopyContainsAllConnectionsAndObjects: every object and connection, on testCopySnapshot.archimate', async () => {
    const { app } = await operationsApp([['m1', COPY_SNAPSHOT]]);
    const all = componentsOf((await viewOf(app, COPY_SNAPSHOT_VIEW)).view);
    expect(counts(all)).toEqual({ objects: 8, connections: 11 });
    const snapshot = await snapshotOf(
      app,
      COPY_SNAPSHOT_VIEW,
      all.map((item) => String(item.id)),
    );
    const views = topFolder(COPY_SNAPSHOT, 'diagrams');
    await apply(app, {
      type: 'createView',
      folder: views,
      viewType: 'ArchimateDiagramModel',
      id: 'target',
    });

    await apply(app, { type: 'paste', view: 'target', snapshot, offset: ORIGIN });

    expect(counts(componentsOf((await viewOf(app, 'target')).view))).toEqual({
      objects: 8,
      connections: 11,
    });
  });

  it('testNestedConnectionIsCopied: the connection between a parent and its child', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const source = await newView(app, 'm1', 'source');
    const target = await newView(app, 'm1', 'target');
    const business = topFolder(archisurance, 'business');
    await apply(app, {
      type: 'compound',
      operations: [
        { type: 'createElement', folder: business, elementType: 'BusinessActor', id: 'actor' },
        { type: 'createElement', folder: business, elementType: 'BusinessRole', id: 'role' },
        {
          type: 'createRelationship',
          relationshipType: 'AssignmentRelationship',
          source: 'actor',
          target: 'role',
          id: 'assignment',
        },
      ],
    });
    await apply(app, {
      type: 'addComponents',
      components: [
        {
          container: { kind: 'view', id: source },
          object: {
            eClass: 'DiagramModelArchimateObject',
            id: 'parent',
            archimateElement: 'actor',
            bounds: { x: 0, y: 0, width: 200, height: 200 },
          },
        },
      ],
    });
    await apply(app, {
      type: 'addComponents',
      components: [
        {
          container: { kind: 'component', id: 'parent' },
          object: {
            eClass: 'DiagramModelArchimateObject',
            id: 'child',
            archimateElement: 'role',
            bounds: { x: 0, y: 0, width: 100, height: 100 },
          },
        },
        {
          container: { kind: 'component', id: 'parent' },
          object: {
            eClass: 'DiagramModelArchimateConnection',
            id: 'connection',
            archimateRelationship: 'assignment',
            source: 'parent',
            target: 'child',
          },
        },
      ],
    });
    // Only the parent is selected; its child and the connection between them come with it.
    const snapshot = await snapshotOf(app, source, ['parent']);

    await apply(app, { type: 'paste', view: target, snapshot, offset: ORIGIN });

    expect(counts(componentsOf((await viewOf(app, target)).view))).toEqual({
      objects: 2,
      connections: 1,
    });
  });

  it('testCopiedObjectsHaveIdentifiersAndParentsWhenPastedToSameDiagramModel: copies', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const all = componentsOf((await viewOf(app, LAYERED_VIEW)).view);
    const snapshot = await snapshotOf(
      app,
      LAYERED_VIEW,
      all.map((item) => String(item.id)),
    );

    const result = await apply(app, {
      type: 'paste',
      view: LAYERED_VIEW,
      snapshot,
      offset: ORIGIN,
    });
    const after = componentsOf((await viewOf(app, LAYERED_VIEW)).view);
    const pastedIds = new Set(result.pasted);
    const pasted = componentsOf({
      children: ((await viewOf(app, LAYERED_VIEW)).view.children as Fields[]).filter((item) =>
        pastedIds.has(item.id as string),
      ),
    });

    expect(after).toHaveLength(all.length * 2);
    const originals = new Set(all.map(conceptOf));
    for (const component of pasted) {
      const shown = conceptOf(component);
      if (shown !== undefined) {
        expect(originals.has(shown)).toBe(false);
        const details = await concept(app, shown);
        expect(details).toBeDefined();
        if (component.eClass === 'DiagramModelArchimateObject') {
          expect(details?.name).toMatch(/ \(copy\)$/);
        }
      }
    }
  });

  it('pastes copies without a read of every new resource', async () => {
    const { app, healthyData } = await operationsApp([['m1', archisurance]]);
    const children = (await viewOf(app, LAYERED_VIEW)).view.children as Fields[];
    const snapshot = await snapshotOf(
      app,
      LAYERED_VIEW,
      children.map((item) => String(item.id)),
    );
    const before = healthyData.calls();

    await apply(app, { type: 'paste', view: LAYERED_VIEW, snapshot, offset: ORIGIN });

    // The restore of the copied concepts tells the overlay that its resources are new, so the
    // searches of addComponents read none of them: 24 calls, where 82 read each one.
    expect(healthyData.calls() - before).toBeLessThanOrEqual(30);
  });

  it('testCopiedObjectsHaveIdentifiersAndParentsWhenPastedToNewArchimateModel: new IDs', async () => {
    // Two imports of the same file hold the same Archi IDs, as two models in Archi may.
    const { app } = await operationsApp([
      ['m1', archisurance],
      ['m2', archisurance],
    ]);
    const all = componentsOf((await viewOf(app, LAYERED_VIEW)).view);
    const snapshot = await snapshotOf(
      app,
      LAYERED_VIEW,
      all.map((item) => String(item.id)),
    );
    const target = await newView(app, 'm2');

    await apply(app, { type: 'paste', view: target, snapshot, offset: ORIGIN }, 'm2');
    const pasted = componentsOf((await viewOf(app, target, 'm2')).view);

    expect(counts(pasted)).toEqual(counts(all));
    const originals = new Set([...all.map((item) => item.id), ...all.map(conceptOf)]);
    for (const component of pasted) {
      expect(originals.has(component.id)).toBe(false);
      const shown = conceptOf(component);
      if (shown !== undefined) {
        expect(originals.has(shown)).toBe(false);
        // Names stay as they are in another model.
        expect((await concept(app, shown, 'm2'))?.name).not.toMatch(/\(copy\)$/);
      }
    }
  });
});

describe('a paste within a compound', { timeout: 60_000 }, () => {
  it('keeps the concepts it copies whole after another operation of the compound', async () => {
    // The paste builds on an overlay of its own over the compound's: before the review fixes of
    // iteration 14 both numbered their pending triples alike, and the copied concepts lost their
    // names and folders.
    const { app } = await operationsApp([['m1', archisurance]]);
    const before = new Set(componentsOf((await viewOf(app, LAYERED_VIEW)).view).map(conceptOf));
    const snapshot = await snapshotOf(app, LAYERED_VIEW, ['4096']);
    const renamed = await concept(app, '1220');

    await apply(app, {
      type: 'compound',
      operations: [
        {
          type: 'rename',
          target: { kind: 'concept', id: '1220' },
          name: 'Renamed in the compound',
          expected: renamed?.version ?? '',
        },
        { type: 'paste', view: LAYERED_VIEW, snapshot, offset: ORIGIN },
      ],
    });

    const copied = componentsOf((await viewOf(app, LAYERED_VIEW)).view)
      .map(conceptOf)
      .filter((id): id is string => id !== undefined && !before.has(id));
    expect(copied.length).toBeGreaterThan(0);
    for (const id of copied) {
      const details = await concept(app, id);
      expect(details?.folderId, id).not.toBe('');
      if (details?.kind === 'element') {
        expect(details.name, id).toMatch(/ \(copy\)$/);
      }
    }
    expect((await concept(app, '1220'))?.name).toBe('Renamed in the compound');
  });
});

describe('the paste operation', { timeout: 60_000 }, () => {
  it('places the copy at the offset, and its inverse deletes what it added', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const view = await viewOf(app, LAYERED_VIEW);
    const [first] = view.view.children as Fields[];
    const snapshot = await snapshotOf(app, LAYERED_VIEW, [String(first?.id)]);
    const bounds = (snapshot.objects[0]?.bounds ?? {}) as { x: number; y: number };

    const result = await apply(app, {
      type: 'paste',
      view: LAYERED_VIEW,
      snapshot,
      offset: { x: 30, y: 40 },
    });
    const [id] = result.pasted ?? [];
    const pasted = componentsOf((await viewOf(app, LAYERED_VIEW)).view).find(
      (item) => item.id === id,
    );
    expect(pasted?.bounds).toMatchObject({ x: bounds.x + 30, y: bounds.y + 40 });
    const copies = componentsOf({ children: [pasted] })
      .map(conceptOf)
      .filter((item) => item !== undefined);
    expect(copies.length).toBeGreaterThan(0);

    const undone = await apply(app, result.inverse);
    expect(componentsOf((await viewOf(app, LAYERED_VIEW)).view)).toHaveLength(
      componentsOf(view.view).length,
    );
    for (const copy of copies) {
      expect(await concept(app, copy)).toBeUndefined();
    }

    // A redo restores the same objects.
    await apply(app, undone.inverse);
    expect(
      componentsOf((await viewOf(app, LAYERED_VIEW)).view).some((item) => item.id === id),
    ).toBe(true);
  });

  it('copies when a concept no longer exists, and refers under Paste Special', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const view = await viewOf(app, LAYERED_VIEW);
    // An element without children, nested in a group of the view.
    const element = componentsOf(view.view).find(
      (item) =>
        item.eClass === 'DiagramModelArchimateObject' &&
        ((item.children as Fields[] | undefined) ?? []).length === 0,
    );
    const snapshot = await snapshotOf(app, LAYERED_VIEW, [String(element?.id)]);
    const shown = new Set(componentsOf({ children: snapshot.objects }).map(conceptOf));

    // Paste Special "reference" into the view that shows them: the same concepts again.
    const reference = await apply(app, {
      type: 'paste',
      view: LAYERED_VIEW,
      snapshot,
      offset: ORIGIN,
      special: 'reference',
    });
    const referenced = componentsOf((await viewOf(app, LAYERED_VIEW)).view).filter((item) =>
      (reference.pasted ?? []).includes(item.id as string),
    );
    expect(referenced.every((item) => shown.has(conceptOf(item)))).toBe(true);

    // Paste Special "duplicate" into a new view: copies.
    const target = await newView(app);
    const duplicate = await apply(app, {
      type: 'paste',
      view: target,
      snapshot,
      offset: ORIGIN,
      special: 'duplicate',
    });
    const [copy] = componentsOf((await viewOf(app, target)).view);
    expect(duplicate.pasted).toEqual([copy?.id]);
    expect(shown.has(conceptOf(copy ?? {}))).toBe(false);

    // The element deleted after the copy: a plain paste into another new view copies it.
    const id = String(element?.archimateElement);
    const details = await concept(app, id);
    await apply(app, {
      type: 'delete',
      targets: [{ target: { kind: 'concept', id }, expected: details?.version ?? '' }],
    });
    const other = await newView(app, 'm1', 'another');
    await apply(app, { type: 'paste', view: other, snapshot, offset: ORIGIN });
    const [again] = componentsOf((await viewOf(app, other)).view);
    expect(conceptOf(again ?? {})).not.toBe(id);
    expect((await concept(app, conceptOf(again ?? {}) ?? ''))?.name).toBe(
      `${String(details?.name)} (copy)`,
    );
  });

  it('matches or copies specializations and copies images into another model', async () => {
    let actor: { readonly id?: string } | undefined;
    visitModel(archisurance, (item) => {
      if (actor === undefined && item.eClass === 'BusinessActor') {
        actor = item;
      }
    });
    const withProfiles = (profiles: Fields[]) =>
      ({
        ...structuredClone(archisurance),
        profiles,
      }) as unknown as ArchimateModel;
    const specialize = (model: ArchimateModel): ArchimateModel => {
      visitModel(model, (item) => {
        if ((item as { id?: string }).id === actor?.id) {
          (item as unknown as { profiles: string[] }).profiles = ['p-source'];
        }
      });
      return model;
    };
    const source = specialize(
      withProfiles([
        {
          eClass: 'Profile',
          id: 'p-source',
          name: 'Customer',
          conceptType: 'BusinessActor',
          specialization: true,
          imagePath: 'images/profile.png',
          features: [],
        },
      ]),
    );
    const { app } = await operationsApp(
      [
        ['m1', source],
        ['m2', withProfiles([])],
        ['m4', withProfiles([])],
        [
          'm3',
          withProfiles([
            {
              eClass: 'Profile',
              id: 'p-there',
              name: 'CUSTOMER',
              conceptType: 'BusinessActor',
              specialization: true,
              features: [],
            },
          ]),
        ],
      ],
      {
        images: {
          m1: new Map([
            ['images/profile.png', new Uint8Array([1, 2, 3])],
            ['images/a.png', new Uint8Array([4, 5, 6])],
          ]),
          m2: new Map([['images/a.png', new Uint8Array([7, 8, 9])]]),
          m4: new Map([['images/elsewhere.png', new Uint8Array([4, 5, 6])]]),
        },
      },
    );
    // A view in m1 with the specialized actor and an image object.
    const view = await newView(app);
    await apply(app, {
      type: 'addComponents',
      components: [
        {
          container: { kind: 'view', id: view },
          object: {
            eClass: 'DiagramModelArchimateObject',
            id: 'actor-object',
            archimateElement: actor?.id,
            bounds: { x: 0, y: 0, width: -1, height: -1 },
          },
        },
        {
          container: { kind: 'view', id: view },
          object: {
            eClass: 'DiagramModelImage',
            id: 'image-object',
            imagePath: 'images/a.png',
            bounds: { x: 200, y: 0, width: 100, height: 100 },
          },
        },
      ],
    });
    const snapshot = await snapshotOf(app, view, ['actor-object', 'image-object']);
    expect(snapshot.profiles.map((profile) => profile.id)).toEqual(['p-source']);

    // m2 lacks the specialization: it is copied with its image; its image object's path differs.
    const into2 = await newView(app, 'm2');
    await apply(app, { type: 'paste', view: into2, snapshot, offset: ORIGIN }, 'm2');
    const pasted2 = componentsOf((await viewOf(app, into2, 'm2')).view);
    const actor2 = await concept(app, conceptOf(pasted2[0] ?? {}) ?? '', 'm2');
    const model2 = (await app.inject({ url: '/api/models/m2' })).json<{
      profiles: { id: string; name: string; imagePath?: string }[];
    }>();
    expect(model2.profiles).toHaveLength(1);
    expect(model2.profiles[0]).toMatchObject({ name: 'Customer', imagePath: 'images/profile.png' });
    expect(actor2?.specializations.map((item) => item.id)).toEqual([model2.profiles[0]?.id]);
    const imagePath = pasted2.find((item) => item.eClass === 'DiagramModelImage')?.imagePath;
    expect(imagePath).not.toBe('images/a.png');
    // A new path of Archi's form, with the extension of the path it had
    // (ArchiveManager.createArchiveImagePathname).
    expect(String(imagePath)).toMatch(/^images\/_.{22}\.png$/);
    expect(isImageName(String(imagePath).slice('images/'.length))).toBe(true);
    const images2 = (await app.inject({ url: '/api/models/m2/images' })).json<ImagesResponse>();
    expect(images2.items.map((image) => image.path).sort()).toEqual(
      ['images/a.png', 'images/profile.png', String(imagePath)].sort(),
    );

    // m3 has a specialization of that name and type: the copy takes it.
    const into3 = await newView(app, 'm3');
    await apply(app, { type: 'paste', view: into3, snapshot, offset: ORIGIN }, 'm3');
    const pasted3 = componentsOf((await viewOf(app, into3, 'm3')).view);
    const model3 = (await app.inject({ url: '/api/models/m3' })).json<{
      profiles: { id: string }[];
    }>();
    expect(model3.profiles.map((profile) => profile.id)).toEqual(['p-there']);
    const actor3 = await concept(app, conceptOf(pasted3[0] ?? {}) ?? '', 'm3');
    expect(actor3?.specializations.map((item) => item.id)).toEqual(['p-there']);

    // m4 holds the bytes of images/a.png under another path: the image object takes that path,
    // as Archi keeps bytes once (ArchiveManager.addByteContentEntry).
    const into4 = await newView(app, 'm4');
    await apply(app, { type: 'paste', view: into4, snapshot, offset: ORIGIN }, 'm4');
    const pasted4 = componentsOf((await viewOf(app, into4, 'm4')).view);
    expect(pasted4.find((item) => item.eClass === 'DiagramModelImage')?.imagePath).toBe(
      'images/elsewhere.png',
    );
    const images4 = (await app.inject({ url: '/api/models/m4/images' })).json<ImagesResponse>();
    expect(images4.items.map((image) => image.path).sort()).toEqual([
      'images/elsewhere.png',
      'images/profile.png',
    ]);
  });

  it('leaves out a view reference to a view outside the model', async () => {
    const { app } = await operationsApp([
      ['m1', archisurance],
      ['m2', archisurance],
    ]);
    const view = await newView(app);
    await apply(app, {
      type: 'addComponents',
      components: [
        {
          container: { kind: 'view', id: view },
          object: {
            eClass: 'DiagramModelReference',
            id: 'reference',
            referencedModel: LAYERED_VIEW,
            bounds: { x: 0, y: 0, width: -1, height: -1 },
          },
        },
        {
          container: { kind: 'view', id: view },
          object: {
            eClass: 'DiagramModelNote',
            id: 'note',
            bounds: { x: 200, y: 0, width: -1, height: -1 },
          },
        },
      ],
    });
    const only = await snapshotOf(app, view, ['reference']);
    const both = await snapshotOf(app, view, ['reference', 'note']);
    const target = await newView(app, 'm2');

    const nothing = await refused(
      app,
      { type: 'paste', view: target, snapshot: only, offset: ORIGIN },
      'm2',
    );
    expect(nothing.status).toBe(400);
    expect(nothing.body.code).toBe('NotApplicable');

    await apply(app, { type: 'paste', view: target, snapshot: both, offset: ORIGIN }, 'm2');
    expect(componentsOf((await viewOf(app, target, 'm2')).view).map((item) => item.eClass)).toEqual(
      ['DiagramModelNote'],
    );
  });

  it('refuses a paste that would add nothing, into another model and into the view referred to (#361)', async () => {
    // Two references to the Layered View with a connection between them: a connection always
    // counted as a component that can be pasted, but it comes only with its ends, so a paste that
    // leaves out both references added nothing, and the empty delete of its inverse answered 500.
    const { app } = await operationsApp([
      ['m1', archisurance],
      ['m2', archisurance],
    ]);
    const view = await newView(app);
    await apply(app, {
      type: 'addComponents',
      components: [
        ...['r1', 'r2'].map((id, index) => ({
          container: { kind: 'view' as const, id: view },
          object: {
            eClass: 'DiagramModelReference',
            id,
            referencedModel: LAYERED_VIEW,
            bounds: { x: 200 * index, y: 0, width: -1, height: -1 },
          },
        })),
        {
          container: { kind: 'component', id: 'r1' },
          object: { eClass: 'DiagramModelConnection', id: 'c1', source: 'r1', target: 'r2' },
        },
      ],
    });
    const snapshot = await snapshotOf(app, view, ['r1', 'r2']);
    expect([snapshot.objects.length, snapshot.connections.length]).toEqual([2, 1]);
    const other = await newView(app, 'm2');
    const layered = counts(componentsOf((await viewOf(app, LAYERED_VIEW)).view));

    for (const [target, modelId] of [
      [other, 'm2'],
      [LAYERED_VIEW, 'm1'],
    ] as const) {
      const nothing = await refused(
        app,
        { type: 'paste', view: target, snapshot, offset: ORIGIN },
        modelId,
      );
      expect([nothing.status, nothing.body.code], JSON.stringify(nothing.body)).toEqual([
        400,
        'NotApplicable',
      ]);
    }
    expect(componentsOf((await viewOf(app, other, 'm2')).view)).toEqual([]);
    expect(counts(componentsOf((await viewOf(app, LAYERED_VIEW)).view))).toEqual(layered);

    // Into another view of the same model both references are pasted, with their connection.
    const third = await newView(app, 'm1', 'third');
    await apply(app, { type: 'paste', view: third, snapshot, offset: ORIGIN });
    expect(counts(componentsOf((await viewOf(app, third)).view))).toEqual({
      objects: 2,
      connections: 1,
    });
  });

  it('refuses another class of view, an unknown view, and a snapshot that is not one', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const [first] = (await viewOf(app, LAYERED_VIEW)).view.children as Fields[];
    const snapshot = await snapshotOf(app, LAYERED_VIEW, [String(first?.id)]);
    await apply(app, { type: 'createView', folder: VIEWS, viewType: 'SketchModel', id: 'sketch' });

    const sketch = await refused(app, { type: 'paste', view: 'sketch', snapshot, offset: ORIGIN });
    expect([sketch.status, sketch.body.code]).toEqual([400, 'NotApplicable']);

    const missing = await refused(app, {
      type: 'paste',
      view: 'nothing',
      snapshot,
      offset: ORIGIN,
    });
    expect([missing.status, missing.body.code]).toEqual([404, 'ObjectNotFound']);

    const wrong = await refused(app, {
      type: 'paste',
      view: LAYERED_VIEW,
      snapshot: { ...snapshot, objects: snapshot.concepts },
      offset: ORIGIN,
    });
    expect([wrong.status, wrong.body.code]).toEqual([400, 'InvalidObject']);

    // A snapshot without a concept that one of its components shows (review of iteration 14: it
    // answered 500 when the paste made copies).
    for (const model of ['m1', 'another-model']) {
      const incomplete = await refused(app, {
        type: 'paste',
        view: LAYERED_VIEW,
        snapshot: { ...snapshot, model, concepts: [] },
        offset: ORIGIN,
      });
      expect([incomplete.status, incomplete.body.code], model).toEqual([400, 'InvalidObject']);
      expect(incomplete.body.message).toMatch(/^The snapshot has no concept /);
    }
  });

  it('refuses a snapshot with a text that a model file cannot hold (#445)', async () => {
    const { app } = await operationsApp([['m1', archisurance]]);
    const [first] = (await viewOf(app, LAYERED_VIEW)).view.children as Fields[];
    const snapshot = await snapshotOf(app, LAYERED_VIEW, [String(first?.id)]);
    const [concept, ...concepts] = snapshot.concepts;
    const response = await refused(app, {
      type: 'paste',
      view: LAYERED_VIEW,
      snapshot: { ...snapshot, concepts: [{ ...concept, name: 'a\u0001b' }, ...concepts] },
      offset: ORIGIN,
    });
    expect([response.status, response.body.code]).toEqual([400, 'InvalidText']);
    expect(response.body.message).toContain('snapshot concepts 0.name');
  });
});
