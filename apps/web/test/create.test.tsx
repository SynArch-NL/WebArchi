// @vitest-environment happy-dom

// Creating in the model tree (iteration 10), as Archi's New ▸ creates
// (TreeModelViewActionFactory, NewElementCommand, NewDiagramCommand): the entries per top-level
// folder, the new object with the client's Archi ID at the end of the folder, selected and
// renamed in place, a new view opened behind the active tab, and the undo that selects the folder.

import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import type {
  FolderResponse,
  OperationRequest,
  OperationResult,
  TreeNode,
} from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Notices, UndoRedo } from '../src/editing/EditingControls.tsx';
import { startI18n } from '../src/i18n/index.ts';
import { markCreated, wasCreated } from '../src/model/newModel.ts';
import type { MenuEntry } from '../src/menu/ContextMenu.tsx';
import { newEntries } from '../src/model/treeActions.ts';
import { ModelTree } from '../src/workbench/tree/ModelTree.tsx';
import { menuProfiles } from '../src/workbench/tree/treeMenu.ts';
import { paletteGroups } from '../src/workbench/views/Palette.tsx';
import {
  useWorkbench,
  WorkbenchProvider,
  type OpenView,
} from '../src/workbench/WorkbenchContext.tsx';
import * as fixtures from './fixtures/archisurance.ts';
import * as recorded from './fixtures/operations.ts';
import { OWNER, renderWithProviders, server, useFixtureServer } from './render.tsx';
import { useLayoutHeight } from './layoutHeight.ts';

const i18n = startI18n();
const t = i18n.t.bind(i18n);

useLayoutHeight(2000);
useFixtureServer();
afterEach(() => {
  cleanup();
});

const labels = (entries: readonly MenuEntry[]) =>
  entries.map((entry) => (entry.kind === 'separator' ? '-' : entry.label));

describe('the entries of New ▸', () => {
  const profiles = [
    { id: 'p-b', name: 'Broker', conceptType: 'BusinessActor' },
    { id: 'p-a', name: 'Agent', conceptType: 'BusinessRole' },
    { id: 'p-n', name: 'Server', conceptType: 'Node' },
    { id: 'p-f', name: 'Factory', conceptType: 'Facility' },
    { id: 'p-j', name: 'Fork', conceptType: 'Junction' },
  ];

  it("offers a folder and the elements of the layer in Archi's order, then its specializations", () => {
    expect(labels(newEntries({ topType: 'strategy', profiles: [] }, t))).toEqual([
      'Folder',
      '-',
      'Resource',
      'Capability',
      'Value Stream',
      'Course of Action',
    ]);
    const business = labels(newEntries({ topType: 'business', profiles }, t));
    expect(business.slice(0, 4)).toEqual(['Folder', '-', 'Business Actor', 'Business Role']);
    expect(business.slice(-3)).toEqual(['-', 'Agent', 'Broker']);
    expect(business).toHaveLength(2 + 13 + 3);
  });

  it("shows a specialization's image as its icon, fitted into 16 pixels, and its class's otherwise (iteration 15)", () => {
    const pictured = menuProfiles('m1', [
      { id: 'p-b', name: 'Broker', conceptType: 'BusinessActor', imagePath: 'images/b.png' },
      { id: 'p-u', name: 'Uses', conceptType: 'ServingRelationship', imagePath: 'images/u.png' },
      { id: 'p-a', name: 'Agent', conceptType: 'BusinessRole' },
    ]);
    // A relationship's specialization has no image (ProfilesManagerDialog.canHaveImage).
    expect(pictured.map((profile) => profile.imageUrl)).toEqual([
      '/api/models/m1/image?path=images%2Fb.png',
      undefined,
      undefined,
    ]);
    const business = newEntries({ topType: 'business', profiles: pictured }, t);
    const icons = Object.fromEntries(
      business.flatMap((entry) =>
        entry.kind === 'action' && entry.id.startsWith('new:profile:')
          ? [[entry.label, entry.icon]]
          : [],
      ),
    );
    expect(icons).toEqual({
      Agent: 'BusinessRole',
      Broker: 'image:/api/models/m1/image?path=images%2Fb.png',
    });
    const palette = paletteGroups(undefined, pictured, t).find(
      (group) => group.id === 'specializations',
    );
    expect(palette?.entries.map((entry) => [entry.label, entry.icon])).toEqual([
      ['Agent', 'BusinessRole'],
      ['Broker', 'image:/api/models/m1/image?path=images%2Fb.png'],
      ['Uses', 'ServingRelationship'],
    ]);
  });

  it('offers the specializations of junctions in the palette, as Archi does', () => {
    const palette = paletteGroups(undefined, profiles, t).find(
      (group) => group.id === 'specializations',
    );
    expect(palette?.entries.map((entry) => entry.label)).toContain('Fork');
  });

  it('separates technology from physical, and other from the junction, as Archi does', () => {
    const technology = labels(newEntries({ topType: 'technology', profiles }, t));
    expect(technology.slice(-9)).toEqual([
      'Artifact',
      '-',
      'Equipment',
      'Facility',
      'Distribution Network',
      'Material',
      '-',
      'Server',
      'Factory',
    ]);
    expect(labels(newEntries({ topType: 'other', profiles }, t))).toEqual([
      'Folder',
      '-',
      'Location',
      'Grouping',
      '-',
      'Junction',
      '-',
      'Fork',
    ]);
  });

  it('offers the views in the Views folder, and only a folder in the Relations folder', () => {
    expect(labels(newEntries({ topType: 'diagrams', profiles }, t))).toEqual([
      'Folder',
      '-',
      'ArchiMate View',
      'Sketch View',
    ]);
    expect(labels(newEntries({ topType: 'relations', profiles }, t))).toEqual(['Folder']);
  });
});

/** The folder of the fixtures that holds Client, and the first of its rows. */
const actors = Object.values(fixtures.folders).find((folder) =>
  folder.items.some((item) => item.id === '1337'),
);
const views =
  fixtures.folders[fixtures.tree.items.find((item) => item.folderType === 'diagrams')?.id ?? ''];
if (actors === undefined || views === undefined) {
  throw new Error('The fixtures lack the Actors or Views folder');
}

function newNode(id: string, type: string, name: string, kind: TreeNode['kind']): TreeNode {
  return { id, kind, type, name, label: name, text: name, usedInViews: false };
}

/**
 * Answers the creates and their undo as the app-api recorded them, with the client's ID, and
 * the folder with the new object while it exists.
 */
function creatingRoutes(
  folder: FolderResponse,
  type: string,
  name: string,
  kind: TreeNode['kind'],
) {
  const sent: OperationRequest[] = [];
  let created: string | undefined;
  server.use(
    http.post('*/api/models/:modelId/operations', async ({ request }) => {
      const body = (await request.json()) as OperationRequest;
      sent.push(body);
      const operation = body.operation;
      if (operation.type === 'delete') {
        created = undefined;
        return HttpResponse.json(recorded.createUndoResult);
      }
      const id = 'id' in operation && typeof operation.id === 'string' ? operation.id : '';
      created = id;
      return HttpResponse.json(
        JSON.parse(
          JSON.stringify(recorded.createResult).replaceAll('id-recorded-actor', id),
        ) as OperationResult,
      );
    }),
    http.get(`*/api/models/:modelId/tree/${folder.folder.id}`, () =>
      HttpResponse.json(
        created === undefined
          ? folder
          : { ...folder, items: [...folder.items, newNode(created, type, name, kind)] },
      ),
    ),
  );
  return sent;
}

function SelectionProbe() {
  const { selection } = useWorkbench();
  return <output aria-label="selection">{selection.map((each) => each.label).join(' | ')}</output>;
}

function renderTree(openView = vi.fn<(view: OpenView) => void>()) {
  renderWithProviders(
    <WorkbenchProvider access={OWNER} modelId={fixtures.MODEL_ID} openView={openView}>
      <UndoRedo />
      <Notices />
      <ModelTree />
      <SelectionProbe />
    </WorkbenchProvider>,
  );
  return openView;
}

const row = (name: string) => screen.getByRole('treeitem', { name });

function chooseNew(on: HTMLElement, entry: string) {
  fireEvent.contextMenu(on);
  const menu = screen.getByRole('menu', { name: 'Model tree menu' });
  fireEvent.click(within(menu).getByRole('menuitem', { name: /^New/ }));
  const submenu = screen.getByRole('menu', { name: 'New' });
  fireEvent.click(within(submenu).getByRole('menuitem', { name: new RegExp(`^${entry}$`) }));
}

describe('creating in the model tree', () => {
  it('creates an element in the folder of the selection, selects it, and renames it in place', async () => {
    const sent = creatingRoutes(actors, 'BusinessActor', 'Business Actor', 'element');
    renderTree();
    fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Business' }));
    fireEvent.doubleClick(await screen.findByRole('treeitem', { name: actors.folder.text }));
    // New ▸ on a concept creates in its folder.
    chooseNew(await screen.findByRole('treeitem', { name: 'Client' }), 'Business Actor');
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    const operation = sent[0]?.operation;
    expect(operation).toMatchObject({
      type: 'createElement',
      folder: actors.folder.id,
      elementType: 'BusinessActor',
    });
    expect(operation !== undefined && 'id' in operation ? operation.id : '').toMatch(
      /^id-[0-9a-f]{32}$/,
    );
    const field = await screen.findByRole('textbox', { name: 'New name' });
    expect(field).toHaveProperty('value', 'Business Actor');
    await waitFor(() => {
      expect(screen.getByRole('status', { name: 'selection' }).textContent).toBe('Business Actor');
    });
    expect(screen.getByRole('button', { name: 'Undo New Element' })).toBeTruthy();

    // Escape keeps the default name; the undo deletes the element and selects its folder.
    fireEvent.keyDown(field, { key: 'Escape' });
    fireEvent.click(screen.getByRole('button', { name: 'Undo New Element' }));
    await waitFor(() => {
      expect(screen.queryByRole('treeitem', { name: 'Business Actor' })).toBeNull();
    });
    const created = operation !== undefined && 'id' in operation ? operation.id : '';
    expect(sent[1]?.operation).toMatchObject({
      type: 'delete',
      targets: [{ target: { kind: 'concept', id: created } }],
    });
    await waitFor(() => {
      expect(screen.getByRole('status', { name: 'selection' }).textContent).toBe(
        actors.folder.label,
      );
    });
  });

  it('drops a name that is typed in another row as the new one comes, with a notice (#596)', async () => {
    const sent = creatingRoutes(actors, 'BusinessActor', 'Business Actor', 'element');
    renderTree();
    fireEvent.doubleClick(await screen.findByRole('treeitem', { name: 'Business' }));
    fireEvent.doubleClick(await screen.findByRole('treeitem', { name: actors.folder.text }));
    const client = await screen.findByRole('treeitem', { name: 'Client' });
    chooseNew(client, 'Business Actor');
    fireEvent.keyDown(client, { key: 'F2' });
    fireEvent.input(screen.getByRole('textbox', { name: 'New name' }), {
      target: { value: 'Cust' },
    });
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: 'New name' })).toHaveProperty(
        'value',
        'Business Actor',
      );
    });
    expect((await screen.findByRole('alert')).textContent).toContain('New name "Cust"');
    expect(sent.map(({ operation }) => operation.type)).toEqual(['createElement']);
  });

  it('creates a view in the Views folder and opens it behind the active tab', async () => {
    const sent = creatingRoutes(views, 'ArchimateDiagramModel', 'New ArchiMate View', 'view');
    const openView = renderTree();
    chooseNew(await screen.findByRole('treeitem', { name: 'Views' }), 'ArchiMate View');
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]?.operation).toMatchObject({
      type: 'createView',
      folder: views.folder.id,
      viewType: 'ArchimateDiagramModel',
    });
    await waitFor(() => {
      expect(openView).toHaveBeenCalled();
    });
    expect(openView.mock.calls[0]?.[0]).toMatchObject({
      label: 'New ArchiMate View',
      inactive: true,
    });
    expect(await screen.findByRole('textbox', { name: 'New name' })).toHaveProperty(
      'value',
      'New ArchiMate View',
    );
    expect(screen.getByRole('button', { name: 'Undo New ArchiMate View' })).toBeTruthy();
  });

  it('offers no New ▸ for the model', async () => {
    renderTree();
    fireEvent.contextMenu(await screen.findByRole('treeitem', { name: 'Archisurance' }));
    const menu = screen.getByRole('menu', { name: 'Model tree menu' });
    expect(within(menu).queryByRole('menuitem', { name: /^New/ })).toBeNull();
    expect(row('Archisurance')).toBeTruthy();
  });
});

describe('a model just created in the library', () => {
  it('opens its Default View behind the tree and renames the model in place', async () => {
    markCreated(fixtures.MODEL_ID);
    const openView = renderTree();
    const field = await screen.findByRole('textbox', { name: 'New name' });
    expect(field).toHaveProperty('value', 'Archisurance');
    await waitFor(() => {
      expect(openView).toHaveBeenCalled();
    });
    const [first] = views.items;
    expect(openView.mock.calls[0]?.[0]).toEqual({
      id: first?.id,
      label: first?.label,
      inactive: true,
    });
    // The mark holds once.
    expect(wasCreated(fixtures.MODEL_ID)).toBe(false);
  });
});
